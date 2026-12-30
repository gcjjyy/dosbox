export interface Overlay {
  files: Array<{path: string; bytes: Uint8Array; mtime?: number}>;
  directories: string[];
  deleted: string[];
}

export interface Options {
  canvas: HTMLCanvasElement;
  /** Remote hard disks C through Y. C is required. */
  drives: Record<string, {url: string; label?: string; readonly?: boolean; overlay?: Partial<Overlay>}>;
  workerUrl?: string | URL;
  config?: string;
  commands?: string[];
  refreshMs?: number;
  onFrame?(width: number, height: number): void;
  onAudio?(interleavedStereo44100: Float32Array): void;
  onError?(error: Error): void;
  onIOError?(error: Error, status: number): void;
  onExit?(): void;
  onChange?(drive: string): void;
}

export class DosboxR {
  constructor(options: Options);
  start(): Promise<string[]>;
  key(code: string, down: boolean, key?: string, altGraph?: boolean): void;
  move(x: number, y: number): void;
  relative(dx: number, dy: number): void;
  button(button: number, down: boolean): void;
  releaseInput(): void;
  pause(paused: boolean): void;
  setCycles(cycles: number): void;
  typeText(text: string): void;
  refresh(drive?: string): void;
  snapshot(drive?: string): Promise<Overlay>;
  destroy(): void;
}
