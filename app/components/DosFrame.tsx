// app/components/DosFrame.tsx
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { AudioBufferMs, GamePort } from "../lib/options";
import { readOverlay } from "../lib/dos-overlay";
import { DosEmulator, type DosEmulatorOpts, type CommandInterface } from "../lib/dos-emulator";
import { containWithin, type Size } from "../lib/viewport-layout";

export type { CommandInterface };
export type { DosEmulator };

export interface DosFrameProps {
  shortcuts?: DosEmulatorOpts["shortcuts"];
  codePage?: 437 | 949;
  gamePort?: GamePort;
  audioBufferMs?: AudioBufferMs;
  autofire?: boolean;
  autoBoxDraw?: boolean;
  loadSave: (signal: AbortSignal) => Promise<Uint8Array | null>;
  driveUrl: string;
  configUrl: string;
  onDriveChange?: () => void;
  onRestoreError?: () => void;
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

export function DosFrame({ shortcuts, audioBufferMs, gamePort, autofire, codePage, autoBoxDraw, loadSave, driveUrl, configUrl, onDriveChange, onRestoreError, onReady, onError, onEmulator, onAudioState, onAudioError, width, height, vAlign = "middle" }: DosFrameProps) {
  // Boot settings must not reset a running DOS session.
  const bootSettings = useRef({ gamePort, autofire, audioBufferMs });
  const options = useRef({ codePage, autoBoxDraw });
  const running = useRef<DosEmulator | null>(null);
  useLayoutEffect(() => {
    const previous = options.current;
    options.current = { codePage, autoBoxDraw };
    if (codePage && previous.codePage !== codePage) running.current?.setCodePage(codePage);
    if (previous.autoBoxDraw !== autoBoxDraw) running.current?.setBoxDrawing(!!autoBoxDraw);
  }, [codePage, autoBoxDraw]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [bootMessage, setBootMessage] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState<Size | null>(null);
  const [frameSize, setFrameSize] = useState<Size | null>(null);
  // Undefined keeps the host preset, null selects native DOS pixels.
  const [aspect, setAspect] = useState<number | null>();
  const fixedSize = width != null && height != null;
  const narrowViewport = useNarrowViewport();
  const preset = fixedSize ? { width, height } : null;
  const ratio = aspect === null && frameSize ? frameSize.width / frameSize.height : aspect;
  const sourceSize = ratio
    ? preset
      ? containWithin({ source: { width: ratio, height: 1 }, bounds: preset })
      : { width: ratio, height: 1 }
    : preset ?? frameSize;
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
    : fixedSize ? sourceSize : null;
  const canvasStyle = displaySize
    ? {
        objectFit: ratio ? "fill" : undefined,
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
    const failBoot = (err: unknown) => {
      if (cancelled) return;
      console.error("[dosframe] boot failed:", err);
      const detail = err instanceof Error ? err.message : String(err);
      setBootMessage(`부팅 실패: ${detail}`);
      onError?.(err);
    };

    async function boot() {
      setBootMessage(null);
      setAspect(undefined);
      const response = await fetch(configUrl, { signal: ac.signal });
      if (!response.ok) throw new Error(`config fetch failed: ${response.status}`);
      let config = await response.text();
      if (cancelled || !ref.current) return;
      // A damaged save must never silently overwrite or erase a user's data.
      let restored = false;
      let overlay;
      try {
        overlay = readOverlay(await loadSave(ac.signal));
        restored = true;
      } catch (error) {
        if (cancelled) return;
        console.warn("[dosframe] could not restore overlay", error);
        onRestoreError?.();
      }
      if (cancelled || !ref.current) return;
      const port = bootSettings.current;
      if (port.audioBufferMs) config += "\n[mixer]\nprebuffer=" + port.audioBufferMs + "\n";
      if (port.gamePort && (port.gamePort !== "auto" || port.autofire)) {
        config += "\n[joystick]\njoysticktype=" + port.gamePort + "\n";
        if (port.autofire && port.gamePort !== "ch" && port.gamePort !== "none") config += "autofire=true\n";
      }
      const initial = options.current;
      if (initial.codePage) {
        config += "\n[dos]\ncodepage=" + initial.codePage + "\n";
        config += "autoboxdraw=" + !!initial.autoBoxDraw + "\n";
      }
      emulator = new DosEmulator({
        onDriveChange: restored ? onDriveChange : undefined,
        canvas: ref.current, shortcuts,
        driveUrl,
        config,
        displayWidth: width,
        displayHeight: height,
        overlay,
        onReady: (ci) => {
          if (cancelled || !emulator) return;
          running.current = emulator;
          // Replay only edits made while starting the worker. An unchanged
          // preference must not override CHCP in the user's AUTOEXEC.BAT.
          const latest = options.current;
          if (latest.codePage && latest.codePage !== initial.codePage) emulator.setCodePage(latest.codePage);
          if (latest.autoBoxDraw !== initial.autoBoxDraw) emulator.setBoxDrawing(!!latest.autoBoxDraw);
          onReady(ci);
        },
        onAspect: ratio => {
          if (!cancelled) setAspect(ratio);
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
    void boot().catch(failBoot);

    return () => {
      cancelled = true;
      running.current = null;
      audioStateActive = false;
      ac.abort();
      if (emulator) {
        onEmulator?.(null);
        onAudioState?.(false);
        void emulator.destroy().catch(() => undefined);
      }
    };
  }, [shortcuts, loadSave, driveUrl, configUrl, onDriveChange, onRestoreError, onReady, onError, onEmulator, onAudioState, onAudioError]);

  return (
    <div ref={stageRef} className={`dos-stage dos-stage--valign-${vAlign}`}>
      <canvas
        ref={ref}
        tabIndex={0}
        className={fixedSize ? "dos-canvas dos-canvas--fixed" : "dos-canvas dos-canvas--fill"}
        style={canvasStyle}
      />
      {bootMessage && <p role="alert" className="dos-error">{bootMessage}</p>}
    </div>
  );
}
