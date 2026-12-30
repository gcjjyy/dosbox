// app/lib/options.ts
//
// Pure (DOM-free) options model: type, defaults, validation, and JSON
// parse/serialize. The React hook (use-options.ts) wraps this with
// localStorage. Kept pure so it's unit-testable in the node test env.

import { RESOLUTIONS, DEFAULT_RESOLUTION, type ResolutionId } from "../components/ResolutionPicker";
import { DEFAULT_CYCLES, clampCycles } from "./cpu-cycles";

export type CanvasVAlign = "top" | "middle" | "bottom";

export const GAME_PORTS = {
  auto: "자동", "2axis": "2축 · 2인", "4axis": "4축 · 1인", "4axis_2": "4축 · 두 번째 패드",
  fcs: "Thrustmaster FCS", ch: "CH Flightstick", none: "사용 안 함",
} as const;

export type GamePort = keyof typeof GAME_PORTS;

export type AudioBufferMs = 25 | 75 | 100;

export interface Options {
  audioBufferMs: AudioBufferMs;
  volume: number;
  gamePort: GamePort;
  autofire: boolean;
  codePage: 437 | 949;
  autoBoxDraw: boolean;
  autoSave: boolean;
  cycles: number;
  resolutionId: ResolutionId;
  canvasVAlign: CanvasVAlign;
  keyboardOpacity: number; // 0..1
}

export const DEFAULT_OPTIONS: Options = {
  volume: 1,
  audioBufferMs: 25,
  gamePort: "auto",
  autofire: false,
  codePage: 949,
  autoBoxDraw: true,
  autoSave: false,
  cycles: DEFAULT_CYCLES,
  resolutionId: DEFAULT_RESOLUTION,
  canvasVAlign: "middle",
  keyboardOpacity: 1,
};

export const OPTIONS_STORAGE_KEY = "dosbox-options";
export const LEGACY_RESOLUTION_KEY = "dosbox-resolution";

function isResolutionId(v: unknown): v is ResolutionId {
  return typeof v === "string" && RESOLUTIONS.some((r) => r.id === v);
}
function isVAlign(v: unknown): v is CanvasVAlign {
  return v === "top" || v === "middle" || v === "bottom";
}
function clamp01(n: unknown, fallback: number): number {
  if (typeof n !== "number" || Number.isNaN(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

// `raw` is the stored blob string (or null). `legacyResolution` is the value of
// the old `dosbox-resolution` key, applied ONLY when no blob exists yet.
export function parseOptions(raw: string | null, legacyResolution?: string | null): Options {
  let obj: Record<string, unknown> = {};
  if (raw) {
    try {
      const p = JSON.parse(raw);
      if (p && typeof p === "object" && !Array.isArray(p)) obj = p as Record<string, unknown>;
    } catch {
      /* ignore — fall through to defaults */
    }
  }

  const resolutionId: ResolutionId = isResolutionId(obj.resolutionId)
    ? obj.resolutionId
    : raw === null && isResolutionId(legacyResolution)
      ? legacyResolution
      : DEFAULT_OPTIONS.resolutionId;

  return {
    audioBufferMs: obj.audioBufferMs === 75 || obj.audioBufferMs === 100
      ? obj.audioBufferMs : DEFAULT_OPTIONS.audioBufferMs,
    volume: clamp01(obj.volume, DEFAULT_OPTIONS.volume),
    gamePort: typeof obj.gamePort === "string" && Object.hasOwn(GAME_PORTS, obj.gamePort)
      ? obj.gamePort as GamePort : DEFAULT_OPTIONS.gamePort,
    autofire: obj.autofire === true,
    autoBoxDraw: obj.autoBoxDraw !== false,
    codePage: obj.codePage === 437 ? 437 : DEFAULT_OPTIONS.codePage,
    autoSave: obj.autoSave === true,
    cycles: typeof obj.cycles === "number"
      ? clampCycles(obj.cycles)
      : DEFAULT_OPTIONS.cycles,
    resolutionId,
    canvasVAlign: isVAlign(obj.canvasVAlign) ? obj.canvasVAlign : DEFAULT_OPTIONS.canvasVAlign,
    keyboardOpacity: clamp01(obj.keyboardOpacity, DEFAULT_OPTIONS.keyboardOpacity),
  };
}

export function serializeOptions(o: Options): string {
  return JSON.stringify(o);
}
