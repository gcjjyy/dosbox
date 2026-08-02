// app/components/DosFrame.tsx
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { unzipSync } from "fflate";
import { DosEmulator, preloadDosboxRuntime, type CommandInterface } from "../lib/dos-emulator";
import { BootScreen, type BootPhase } from "./BootScreen";
import { clearUserState, readUserState } from "../lib/user-state";
import { containWithin, type Size } from "../lib/viewport-layout";
import { AUDIO_UNLOCK_TARGET_PROPS } from "../lib/dos-audio-unlock-target";

export type { CommandInterface };
export type { DosEmulator };

export interface DosFrameProps {
  bundleUrl: string;
  configUrl: string;
  onReady: (ci: CommandInterface) => void;
  onError?: (err: unknown) => void;
  /** Called when DosEmulator instance is available (and again with null on unmount). */
  onEmulator?: (emu: DosEmulator | null) => void;
  /** Reports whether the emulator's AudioWorklet output is connected and running. */
  onAudioState?: (ready: boolean) => void;
  /** Reports a recoverable audio-output failure without failing emulator boot. */
  onAudioError?: (message: string) => void;
  /** Display width in CSS px. null → fill available space (object-fit contain). */
  width?: number | null;
  /** Display height in CSS px. null → fill available space. */
  height?: number | null;
  /** Vertical alignment of the canvas within the stage. Default "middle". */
  vAlign?: "top" | "middle" | "bottom";
  canvasOverlay?: ReactNode;
}

// Progress budget across the boot phases. Sums to 1.0.
//   wait     : fetching the runtime config
//   download : fetching the DOS ZIP bundle (real bytes/total)
//   runtime  : loading/instantiating the DOSBox JS/WASM runtime
//   extract  : unpacking the DOS files into the WASM filesystem
//   boot     : extract complete → first frame from the emulator
const W = { wait: 0.02, download: 0.77, runtime: 0.2, extract: 0.005, boot: 0.005 } as const;
const MAX_USER_STATE_BYTES = 3_500_000;
const BOOT_OVERLAY_OUT_MS = 280;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function streamBundle(
  url: string,
  signal: AbortSignal,
  onDownload: (fraction: number) => void,
): Promise<Uint8Array> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`bundle fetch failed: ${r.status}`);
  const totalHeader = r.headers.get("Content-Length");
  const total = totalHeader ? Number(totalHeader) : 0;
  if (!r.body) {
    // Older browsers / shimmed responses — fall back to a single arrayBuffer.
    const buf = new Uint8Array(await r.arrayBuffer());
    onDownload(1);
    return buf;
  }
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total > 0) onDownload(Math.min(1, received / total));
  }
  // Concat. We allocate a fresh contiguous buffer because the WASM bridge
  // wants a single Uint8Array.
  const out = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  if (total === 0) onDownload(1);
  return out;
}

// Persistent bundle cache. The DOS zip is ~100 MB — too large for the browser
// HTTP disk cache to retain reliably (Chrome/Firefox evict very large entries
// even when the response is marked immutable), so it re-downloads on every
// boot. We store it ourselves in the Cache Storage API, keyed by the versioned
// URL, which lives in the origin's persistent storage quota and survives
// reloads. On a version bump the ?v= URL changes; we fetch the new one and
// prune the stale entry. Caching is best-effort — any failure (no Cache
// Storage on insecure origins, quota exceeded) falls back to a plain download.
const BUNDLE_CACHE = "dos-bundle-v1";

async function openBundleCache(): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return null;
    return await caches.open(BUNDLE_CACHE);
  } catch {
    return null;
  }
}

async function streamBundleCached(
  url: string,
  signal: AbortSignal,
  onDownload: (fraction: number) => void,
): Promise<Uint8Array> {
  const cache = await openBundleCache();

  // Cache hit: serve the stored bytes locally — no network round-trip.
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) {
        const buf = new Uint8Array(await hit.arrayBuffer());
        onDownload(1);
        return buf;
      }
    } catch {
      // Corrupt/unreadable entry — fall through and re-download.
    }
  }

  // Miss: download over the network with progress, then persist for next boot.
  const bytes = await streamBundle(url, signal, onDownload);
  if (cache) {
    try {
      const current = new Request(url).url;
      await cache.put(
        current,
        new Response(bytes as BodyInit, {
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(bytes.length),
          },
        }),
      );
      // The cache is dedicated to this bundle, so drop every other entry —
      // these are stale ?v= versions from earlier builds.
      for (const req of await cache.keys()) {
        if (req.url !== current) await cache.delete(req);
      }
    } catch {
      // Quota or storage failure — caching is best-effort, ignore.
    }
  }
  return bytes;
}

async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`config fetch failed: ${r.status}`);
  return r.text();
}

function readValidUserState(): Uint8Array | null {
  const overlay = readUserState();
  if (!overlay) return null;
  if (overlay.byteLength > MAX_USER_STATE_BYTES) {
    console.warn("[dosframe] ignoring oversized saved user state:", overlay.byteLength);
    clearUserState();
    return null;
  }
  try {
    unzipSync(overlay);
    return overlay;
  } catch (err) {
    console.warn("[dosframe] ignoring invalid saved user state:", err);
    clearUserState();
    return null;
  }
}

function useNarrowViewport(): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 640px)");
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return matches;
}

export function DosFrame({ bundleUrl, configUrl, onReady, onError, onEmulator, onAudioState, onAudioError, width, height, vAlign = "middle", canvasOverlay }: DosFrameProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [bootVisible, setBootVisible] = useState(true);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<BootPhase>("wait");
  const [bootMessage, setBootMessage] = useState<string | null>(null);
  const [overlayPos, setOverlayPos] = useState({ left: 16, top: 16 });
  const [stageSize, setStageSize] = useState<Size | null>(null);
  const [frameSize, setFrameSize] = useState<Size | null>(null);
  const fixedSize = width != null && height != null;
  const narrowViewport = useNarrowViewport();
  const sourceSize = fixedSize ? { width, height } : frameSize;
  const shouldContain = Boolean(sourceSize && stageSize && (!fixedSize || narrowViewport));
  const containedSize = shouldContain && sourceSize && stageSize
    ? containWithin({
        source: sourceSize,
        bounds: stageSize,
        maxScale: fixedSize ? 1 : undefined,
      })
    : null;
  const displaySize = containedSize && containedSize.width > 0 && containedSize.height > 0
    ? containedSize
    : fixedSize
      ? { width, height }
      : null;
  const canvasStyle = displaySize
    ? {
        "--dos-canvas-width": `${displaySize.width}px`,
        "--dos-canvas-height": `${displaySize.height}px`,
        width: `var(--dos-canvas-width, ${fixedSize ? `${width}px` : "100%"})`,
        height: `var(--dos-canvas-height, ${fixedSize ? `${height}px` : "100%"})`,
      } as CSSProperties
    : undefined;

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const update = () => {
      const rect = stage.getBoundingClientRect();
      const next = {
        width: Math.max(0, rect.width),
        height: Math.max(0, rect.height),
      };
      setStageSize((prev) => (
        prev && prev.width === next.width && prev.height === next.height ? prev : next
      ));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const canvas = ref.current;
    if (!stage || !canvas) return;

    const update = () => {
      const stageRect = stage.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const left = Math.max(0, Math.round(canvasRect.left - stageRect.left + 12));
      const top = Math.max(0, Math.round(canvasRect.top - stageRect.top + 12));
      setOverlayPos((prev) => (prev.left === left && prev.top === top ? prev : { left, top }));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    ro.observe(canvas);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [fixedSize, width, height, vAlign]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (fixedSize) {
      canvas.style.setProperty("width", `var(--dos-canvas-width, ${width}px)`, "important");
      canvas.style.setProperty("height", `var(--dos-canvas-height, ${height}px)`, "important");
    } else {
      canvas.style.setProperty("width", "var(--dos-canvas-width, 100%)", "important");
      canvas.style.setProperty("height", "var(--dos-canvas-height, 100%)", "important");
    }
  }, [fixedSize, width, height]);

  useEffect(() => {
    const ac = new AbortController();
    let cancelled = false;
    let audioStateActive = true;
    let emulator: DosEmulator | null = null;
    let runtimePromise: Promise<void> | null = null;

    const failBoot = (err: unknown) => {
      if (cancelled) return;
      console.error("[dosframe] boot failed:", err);
      const detail = err instanceof Error ? err.message : String(err);
      setBootMessage(`부팅 실패: ${detail}`);
      onError?.(err);
    };

    function setPhaseProgress(p: BootPhase, fraction: number) {
      if (cancelled) return;
      // Translate phase + intra-phase fraction into a global [0,1] value.
      const f = Math.max(0, Math.min(1, fraction));
      let base = 0;
      if (p === "download") base = W.wait;
      else if (p === "runtime") base = W.wait + W.download;
      else if (p === "extract") base = W.wait + W.download + W.runtime;
      else if (p === "boot") base = W.wait + W.download + W.runtime + W.extract;
      const slice =
        p === "wait" ? W.wait :
        p === "download" ? W.download :
        p === "runtime" ? W.runtime :
        p === "extract" ? W.extract :
        W.boot;
      setPhase(p);
      setProgress((prev) => {
        const next = base + slice * f;
        // Progress is monotonic — protects against any out-of-order callbacks.
        return next > prev ? next : prev;
      });
    }

    async function boot() {
      // ── 1. fetch config ────────────────────────────────────────────
      setPhaseProgress("wait", 0);
      let config: string;
      try {
        config = await fetchText(configUrl, ac.signal);
      } catch (err) {
        failBoot(err);
        return;
      }
      setPhaseProgress("wait", 1);
      if (cancelled || !ref.current) return;
      runtimePromise = preloadDosboxRuntime();

      // ── 2. download bundle (real bytes via streaming reader) ───────
      let bundle: Uint8Array;
      try {
        setPhaseProgress("download", 0);
        bundle = await streamBundleCached(bundleUrl, ac.signal, (f) => setPhaseProgress("download", f));
      } catch (err) {
        failBoot(err);
        return;
      }
      if (cancelled || !ref.current) return;
      setPhaseProgress("download", 1);
      setPhaseProgress("runtime", 0);
      try {
        await runtimePromise;
      } catch (err) {
        failBoot(err);
        return;
      }
      if (cancelled || !ref.current) return;

      // ── 3. extract (BackendOptions.onExtractProgress) ─ 4. boot ────
      setPhaseProgress("extract", 0);
      // Read the per-user save (if any) once at boot. The toolbar's reactive
      // useUserState() hook covers UI; the engine just needs the bytes here.
      const overlay = readValidUserState();
      emulator = new DosEmulator({
        canvas: ref.current,
        bundle,
        config,
        displayWidth: width,
        displayHeight: height,
        overlay,
        onRuntimeReady: () => {
          setPhaseProgress("runtime", 1);
          setPhaseProgress("extract", 0);
        },
        onExtractProgress: (f) => setPhaseProgress("extract", f),
        onBeforeStart: async () => {
          if (cancelled) return;
          // Extract is done here, but the bridge doesn't always emit a final
          // 1.0 progress tick. Hide the overlay before callMain() so any
          // pre-yield DOSBox startup work cannot visibly freeze CSS animation.
          setPhaseProgress("extract", 1);
          setPhaseProgress("boot", 0.4);
          await nextAnimationFrame();
          if (cancelled) return;
          setBootVisible(false);
          await delay(BOOT_OVERLAY_OUT_MS + 40);
        },
        onReady: (ci) => {
          if (!cancelled) onReady(ci);
        },
        onFirstFrame: () => {
          if (!cancelled) setPhaseProgress("boot", 1);
        },
        onFrameSize: (frameWidth, frameHeight) => {
          if (cancelled) return;
          setFrameSize((prev) => (
            prev && prev.width === frameWidth && prev.height === frameHeight
              ? prev
              : { width: frameWidth, height: frameHeight }
          ));
        },
        onAudioState: (ready) => {
          if (audioStateActive) onAudioState?.(ready);
        },
        onAudioError: (message) => {
          if (audioStateActive) onAudioError?.(message);
        },
        onError: failBoot,
      });
      onEmulator?.(emulator);
    }
    void boot();

    return () => {
      cancelled = true;
      audioStateActive = false;
      ac.abort();
      if (emulator) {
        onEmulator?.(null);
        onAudioState?.(false);
        void emulator.destroy().catch(() => undefined);
      }
    };
  }, [bundleUrl, configUrl, onReady, onError, onEmulator, onAudioState, onAudioError]);

  return (
    <div ref={stageRef} className={`dos-stage dos-stage--valign-${vAlign}`}>
      <canvas
        ref={ref}
        tabIndex={0}
        className={fixedSize ? "dos-canvas dos-canvas--fixed" : "dos-canvas dos-canvas--fill"}
        style={canvasStyle}
      />
      {canvasOverlay && (
        <div
          {...AUDIO_UNLOCK_TARGET_PROPS}
          className="audio-unlock"
          style={{ left: `${overlayPos.left}px`, top: `${overlayPos.top}px` }}
        >
          {canvasOverlay}
        </div>
      )}
      <BootScreen visible={bootVisible} progress={progress} phase={phase} message={bootMessage} />
    </div>
  );
}
