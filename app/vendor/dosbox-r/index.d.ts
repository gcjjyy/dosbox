export interface Overlay {
  files: Array<{path: string; bytes: Uint8Array; mtime?: number}>;
  directories: string[];
  deleted: string[];
}

export type MediaDrive = "A" | "B" | "D";
export interface MountedMedia {
  drive: MediaDrive;
  name: string;
  size: number;
  readonly: boolean;
}

export interface Options {
  canvas: HTMLCanvasElement;
  /** Remote hard disks C through Y. C is required. */
  drives: Record<string, {url: string; label?: string; readonly?: boolean; overlay?: Partial<Overlay>}>;
  workerUrl?: string | URL;
  config?: string;
  commands?: string[];
  refreshMs?: number;
  onSettings?(open: boolean): void;
  onConfigSaved?(text: string): void;
  onMediaRequest?(drive: string | null): void;
  /** Requested display width / height, or null for native pixels. */
  onAspect?(ratio: number | null): void;
  onFrame?(width: number, height: number): void;
  /** Raw PCM when a playback worklet is not connected. */
  onAudio?(interleavedStereo44100: Float32Array): void;
  onError?(error: Error): void;
  onIOError?(error: Error, status: number): void;
  onExit?(): void;
  onChange?(drive: string): void;
}

export class DosboxR {
  constructor(options: Options);
  start(): Promise<string[]>;
  /** Link audio-processor.js directly to the VM worker, or disconnect with null. */
  connectAudio(node: AudioWorkletNode | null): void;
  /** Button bits 0–3 are A/B/X/Y, 4–7 are D-pad, 8–15 are standard buttons 4–11. */
  gamepad(slot: 0 | 1, connected: boolean, axes: Float32Array, buttons: number): void;
  key(code: string, down: boolean, key?: string, altGraph?: boolean): void;
  move(x: number, y: number): void;
  relative(dx: number, dy: number): void;
  button(button: number, down: boolean): void;
  releaseInput(): void;
  pause(paused: boolean): void;
  setCycles(cycles: number): void;
  toggleSettings(): void;
  toggleStats(): void;
  settingsWheel(notches: number): void;
  /** Detect connected CP437 borders in Korean text mode. */
  setBoxDrawing(enabled: boolean): void;
  setCodePage(value: 437 | 949): void;
  textLines(): Promise<string[]>;
  /** Return a PNG of the current guest screen. */
  screenshot(): Promise<Uint8Array>;
  fastForward(enabled: boolean): void;
  typeText(text: string): void;
  refresh(drive?: string): void;
  snapshot(drive?: string): Promise<Overlay>;
  /** A and B accept local IMG/IMZ floppies. D accepts a read-only ISO. */
  mountMedia(drive: MediaDrive, file: File): Promise<MountedMedia>;
  ejectMedia(drive: MediaDrive): Promise<void>;
  /** Return a raw IMG including the floppy's current guest writes. */
  exportFloppy(drive: "A" | "B"): Promise<Uint8Array>;
  destroy(): void;
}

export function attachControls(vm: DosboxR, canvas: HTMLCanvasElement, options?: {
  keyboard?: boolean;
  keys?: Record<string, string | null>;
  gamepads?: boolean;
}): () => void;
export function parseMapper(text: string, format?: "sdl1" | "sdl2"): {
  keys: Record<string, string | null>;
  warnings: string[];
};
