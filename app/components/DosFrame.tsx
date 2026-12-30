// app/components/DosFrame.tsx
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { readOverlay } from "../lib/dos-overlay";
import { DosEmulator, type CommandInterface } from "../lib/dos-emulator";
import { BootScreen, type BootPhase } from "./BootScreen";
import { readUserState } from "../lib/user-state";
import { containWithin, type Size } from "../lib/viewport-layout";
import { AUDIO_UNLOCK_TARGET_PROPS } from "../lib/dos-audio-unlock-target";

export type { CommandInterface };
export type { DosEmulator };

export interface DosFrameProps {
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
  canvasOverlay?: ReactNode;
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

export function DosFrame({ driveUrl, configUrl, onDriveChange, onRestoreError, onReady, onError, onEmulator, onAudioState, onAudioError, width, height, vAlign = "middle", canvasOverlay }: DosFrameProps) {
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
    const failBoot = (err: unknown) => {
      if (cancelled) return;
      setBootVisible(true);
      console.error("[dosframe] boot failed:", err);
      const detail = err instanceof Error ? err.message : String(err);
      setBootMessage(`부팅 실패: ${detail}`);
      onError?.(err);
    };

    async function boot() {
      setBootVisible(true);
      setBootMessage(null);
      setPhase("wait");
      setProgress(0.05);
      const response = await fetch(configUrl, { signal: ac.signal });
      if (!response.ok) throw new Error(`config fetch failed: ${response.status}`);
      const config = await response.text();
      if (cancelled || !ref.current) return;
      setPhase("runtime");
      setProgress(0.25);
      // A damaged save must never silently overwrite or erase a user's data.
      let restored = false;
      let overlay;
      try {
        overlay = readOverlay(await readUserState());
        restored = true;
      } catch (error) {
        if (cancelled) return;
        console.warn("[dosframe] could not restore local overlay", error);
        onRestoreError?.();
      }
      if (cancelled || !ref.current) return;
      emulator = new DosEmulator({
        onDriveChange: restored ? onDriveChange : undefined,
        canvas: ref.current,
        driveUrl,
        config,
        displayWidth: width,
        displayHeight: height,
        overlay,
        onRuntimeReady: () => {
          if (cancelled) return;
          setProgress(0.85);
          setPhase("boot");
        },
        onReady: (ci) => {
          if (!cancelled) onReady(ci);
        },
        onFirstFrame: () => {
          if (cancelled) return;
          setProgress(1);
          setBootVisible(false);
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
      audioStateActive = false;
      ac.abort();
      if (emulator) {
        onEmulator?.(null);
        onAudioState?.(false);
        void emulator.destroy().catch(() => undefined);
      }
    };
  }, [driveUrl, configUrl, onDriveChange, onRestoreError, onReady, onError, onEmulator, onAudioState, onAudioError]);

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
