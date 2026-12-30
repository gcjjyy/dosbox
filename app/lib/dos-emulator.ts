import { DosboxR, attachControls, parseMapper, type Overlay, type MediaDrive } from "../vendor/dosbox-r/index.js";
import { createDosHotkeys, type DosHotkeyActions } from "./dos-hotkeys";
import { engineId } from "../vendor/dosbox-r/version";
import { writeOverlay } from "./dos-overlay";
import { audioSession } from "./audio-session";
import { DosAudioGate } from "./dos-audio-gate";
import { isAudioUnlockTouchTarget } from "./dos-audio-unlock-target";
import { browserCode, virtualCode } from "./dos-input";
import { PROCESSOR_NAME, WORKLET_URL } from "./dos-audio-worklet";
import { SingleFlight } from "./single-flight";

const AUDIO_RATE = 44100;

export interface CommandInterface {
  exit: () => Promise<void>;
  soundFrequency: () => number;
  simulateKeyPress: (...keyCodes: number[]) => void;
  sendKeyEvent: (keyCode: number, pressed: boolean) => void;
  sendMouseMotion: (x: number, y: number) => void;
  sendMouseRelativeMotion: (x: number, y: number) => void;
  sendMouseButton: (button: number, pressed: boolean) => void;
  sendMouseSync: () => void;
  persist: (onlyChanges?: boolean) => Promise<Uint8Array | null | { drives: unknown[] }>;
  sendBackendEvent: (event: unknown) => void;
  events: () => CommandInterfaceEvents;
}

export interface CommandInterfaceEvents {
  onFrame: (fn: (rgb: Uint8Array | null, rgba: Uint8Array | null) => void) => void;
  onFrameSize: (fn: (w: number, h: number) => void) => void;
  onExit: (fn: () => void) => void;
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timeout ${ms}ms`)), ms),
    ),
  ]);
}

function resampleInterleaved(input: Float32Array, channels: number, ratio: number): Float32Array {
  if (Math.abs(ratio - 1) < 0.001) return new Float32Array(input);
  const frames = Math.floor(input.length / channels);
  const outFrames = Math.max(1, Math.round(frames * ratio));
  const out = new Float32Array(outFrames * channels);
  const invRatio = frames / outFrames;
  const lastFrame = frames - 1;
  for (let frame = 0; frame < outFrames; frame++) {
    const srcPos = frame * invRatio;
    const srcFrame = Math.floor(srcPos);
    const frac = srcPos - srcFrame;
    const aFrame = Math.min(srcFrame, lastFrame);
    const bFrame = Math.min(srcFrame + 1, lastFrame);
    for (let ch = 0; ch < channels; ch++) {
      const a = input[aFrame * channels + ch] ?? 0;
      const b = input[bFrame * channels + ch] ?? a;
      out[frame * channels + ch] = a + (b - a) * frac;
    }
  }
  return out;
}

class EventHub implements CommandInterfaceEvents {
  private frameFns: Array<(rgb: Uint8Array | null, rgba: Uint8Array | null) => void> = [];
  private frameSizeFns: Array<(w: number, h: number) => void> = [];
  private exitFns: Array<() => void> = [];

  onFrame(fn: (rgb: Uint8Array | null, rgba: Uint8Array | null) => void): void { this.frameFns.push(fn); }
  onFrameSize(fn: (w: number, h: number) => void): void { this.frameSizeFns.push(fn); }
  onExit(fn: () => void): void { this.exitFns.push(fn); }

  emitFrameSize(w: number, h: number): void { for (const fn of this.frameSizeFns) fn(w, h); }
  emitFrame(): void { for (const fn of this.frameFns) fn(null, null); }
  emitExit(): void { for (const fn of this.exitFns) fn(); }
}

export interface DosEmulatorOpts {
  canvas: HTMLCanvasElement;
  driveUrl: string;
  config: string;
  shortcuts?: Pick<DosHotkeyActions, "settings" | "media" | "cycles">;
  displayWidth?: number | null;
  displayHeight?: number | null;
  overlay?: Overlay;
  onReady?: (ci: CommandInterface) => void;
  onFirstFrame?: () => void;
  onAspect?: (ratio: number | null) => void;
  onFrameSize?: (width: number, height: number) => void;
  onError?: (err: unknown) => void;
  onDriveChange?: () => void;
  onRuntimeReady?: () => void;
  onAudioState?: (ready: boolean) => void;
  onAudioError?: (message: string) => void;
}

export class DosEmulator {
  private opts: DosEmulatorOpts;
  private canvas: HTMLCanvasElement;
  private vm: DosboxR | null = null;
  private ci: CommandInterface | null = null;
  private events = new EventHub();
  private audioCtx: AudioContext | null = null;
  private audioNode: AudioWorkletNode | null = null;
  private audioGate: DosAudioGate;
  private audioSetupFlight = new SingleFlight<boolean>();
  private audioUnlockFlight = new SingleFlight<boolean>();
  private audioSessionUnsubscribe: (() => void) | null = null;
  private audioNodeProcessorError: ((event: Event) => void) | null = null;
  private audioSourceRate = AUDIO_RATE;
  private audioChannels = 2;
  private resampleRatio = 1;
  private firstFrame = false;
  private frameWidth = 0;
  private frameHeight = 0;
  private exiting = false;
  private remapping = false;
  private engineSettings = false;
  private readonly onWheel = (event: WheelEvent) => {
    if (!this.engineSettings) return;
    event.preventDefault();
    this.vm?.settingsWheel(-Math.sign(event.deltaY));
  };
  private detachControls?: () => void;
  private readonly hotkeys = createDosHotkeys({
    tap: code => { this.vm?.key(code, true); this.vm?.key(code, false); },
    ctrlAltDel: () => {
      const keys = ["ControlLeft", "AltLeft", "Delete"];
      for (const key of keys) this.vm?.key(key, true);
      for (const key of keys.reverse()) this.vm?.key(key, false);
    },
    cycles: step => this.opts.shortcuts?.cycles(step),
    settings: () => this.opts.shortcuts?.settings(),
    media: () => this.opts.shortcuts?.media(),
    fullscreen: () => {
      const elem = this.canvas.parentElement;
      const request = document.fullscreenElement ? document.exitFullscreen() : elem?.requestFullscreen?.();
      void request?.catch(() => this.focusCanvas());
    },
    screenshot: () => {
      void this.downloadScreenshot().catch(e => console.warn("[dosbox-r] capture failed", e));
    },
  });
  private readonly releaseInput = () => {
    this.hotkeys.reset();
    this.vm?.releaseInput();
  };

  private leftTouchDown = false;
  private rightTouchActive = false;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressStart = { x: 0.5, y: 0.5 };
  private suppressMouseUntil = 0;
  private touchStartedOnCanvas = false;
  private touchMoved = false;
  private clickReleaseTimers = new Set<ReturnType<typeof setTimeout>>();

  private readonly onPointerDown: (e: PointerEvent) => void;
  private readonly onPointerMove: (e: PointerEvent) => void;
  private readonly onPointerUp: (e: PointerEvent) => void;
  private readonly onTouchStart: (e: TouchEvent) => void;
  private readonly onTouchMove: (e: TouchEvent) => void;
  private readonly onTouchEnd: (e: TouchEvent) => void;
  private readonly onKeyCapture: (e: KeyboardEvent) => void;
  private readonly onContextMenu: (e: MouseEvent) => void;

  constructor(opts: DosEmulatorOpts) {
    this.opts = opts;
    this.canvas = opts.canvas;
    this.audioGate = new DosAudioGate(
      audioSession,
      () => this.prepareAudioForGate(),
    );
    this.audioSessionUnsubscribe = audioSession.subscribe(this.handleAudioSessionStateChange);
    this.canvas.style.imageRendering = "auto";
    this.applyDisplaySize();

    this.onPointerDown = (e) => this.handlePointer(e, "down");
    this.onPointerMove = (e) => this.handlePointer(e, "move");
    this.onPointerUp = (e) => this.handlePointer(e, "up");
    this.onTouchStart = (e) => this.handleTouchEvent(e, "down");
    this.onTouchMove = (e) => this.handleTouchEvent(e, "move");
    this.onTouchEnd = (e) => this.handleTouchEvent(e, "up");
    this.onKeyCapture = (e) => this.handleKeyCapture(e);
    this.onContextMenu = (e) => e.preventDefault();

    void this.boot().catch((err) => {
      if (!this.exiting) opts.onError?.(err);
    });
  }

  private async boot(): Promise<void> {
    const vm = this.vm = new DosboxR({
      canvas: this.canvas,
      drives: { C: { url: this.opts.driveUrl, overlay: this.opts.overlay } },
      workerUrl: `/dosbox-r/worker.js?v=${engineId}`,
      config: this.opts.config,
      onChange: this.opts.onDriveChange,
      onSettings: open => {
        this.engineSettings = open;
        if (open && document.pointerLockElement === this.canvas) document.exitPointerLock();
      },
      onMediaRequest: () => this.opts.shortcuts?.media(),
      onConfigSaved: text => {
        this.download(new Blob([text], { type: "text/plain" }), "DOSBOX-R.conf");
      },
      onAspect: this.opts.onAspect,
      onFrame: (width, height) => this.handleFrame(width, height),
      onAudio: (samples) => this.pushAudio(samples, 2),
      onIOError: (error) => console.warn("[dosbox-r] drive I/O", error),
      onError: (error) => { if (!this.exiting) this.opts.onError?.(error); },
      onExit: () => this.events.emitExit(),
    });
    const warnings = await vm.start();
    if (this.exiting) return;
    for (const warning of warnings) console.warn("[dosbox-r]", warning);
    this.opts.onRuntimeReady?.();
    this.ci = this.createCommandInterface(vm);
    this.detachControls = attachControls(vm, this.canvas, { keyboard: false });
    this.attachListeners();
    await this.attachAudioIfUnlocked();
    if (this.exiting) return;
    this.focusCanvas();
    this.opts.onReady?.(this.ci);
  }

  private createCommandInterface(vm: DosboxR): CommandInterface {
    const sendKeyEvent = (keyCode: number, down: boolean) => {
      const code = virtualCode(keyCode);
      if (code) vm.key(code, down);
    };
    return {
      exit: async () => {
        vm.destroy();
        this.events.emitExit();
      },
      soundFrequency: () => AUDIO_RATE,
      simulateKeyPress: (...codes) => {
        for (const code of codes) {
          sendKeyEvent(code, true);
          sendKeyEvent(code, false);
        }
      },
      sendKeyEvent,
      sendMouseMotion: (x, y) => vm.move(x, y),
      sendMouseRelativeMotion: (dx, dy) => vm.relative(dx, dy),
      sendMouseButton: (button, down) => vm.button(button, down),
      sendMouseSync: () => undefined,
      persist: async () => writeOverlay(await vm.snapshot()),
      sendBackendEvent: () => undefined,
      events: () => this.events,
    };
  }

  private handleFrame(width: number, height: number): void {
    if (width > 0 && height > 0 && (this.frameWidth !== width || this.frameHeight !== height)) {
      this.frameWidth = width;
      this.frameHeight = height;
      this.events.emitFrameSize(width, height);
      this.opts.onFrameSize?.(width, height);
    }
    this.applyDisplaySize();
    this.events.emitFrame();
    if (!this.firstFrame) {
      this.firstFrame = true;
      this.opts.onFirstFrame?.();
    }
  }

  private pushAudio(samples: Float32Array, channels: number): void {
    const node = this.audioNode;
    if (!node || samples.length === 0) return;
    const toSend = resampleInterleaved(samples, channels, this.resampleRatio);
    node.port.postMessage({ type: "audio", samples: toSend, channels }, [toSend.buffer]);
  }

  private async setupAudio(sourceRate: number): Promise<boolean> {
    return this.audioSetupFlight.run(() => this.prepareAudioOutput(sourceRate));
  }

  private async prepareAudioForGate(): Promise<boolean> {
    try {
      return await this.setupAudio(this.audioSourceRate || AUDIO_RATE);
    } catch {
      this.reportAudioFailure("오디오 출력 준비 실패");
      return false;
    }
  }

  private async attachAudioIfUnlocked(): Promise<boolean> {
    if (this.exiting) return false;
    try {
      return await this.audioGate.attachIfUnlocked();
    } catch {
      this.reportAudioFailure("오디오 출력 준비 실패");
      return false;
    }
  }

  private handleAudioSessionStateChange = (): void => {
    if (this.exiting || audioSession.getSnapshot() !== "running") return;
    void this.attachAudioIfUnlocked();
  };

  private async prepareAudioOutput(sourceRate: number): Promise<boolean> {
    if (this.exiting) return false;
    this.audioCtx ??= audioSession.getContext();
    if (this.audioNode) return this.reportAudioState();

    this.resampleRatio = this.audioCtx.sampleRate / sourceRate;
    if (!this.audioCtx.audioWorklet || typeof this.audioCtx.audioWorklet.addModule !== "function") {
      throw new Error("AudioWorklet API missing");
    }

    await withTimeout(this.audioCtx.audioWorklet.addModule(WORKLET_URL), 6000, "addModule");
    if (this.exiting) return false;

    let node: AudioWorkletNode | null = null;
    try {
      node = new AudioWorkletNode(this.audioCtx, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [this.audioChannels],
      });
    } catch {
      node = new AudioWorkletNode(this.audioCtx, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
      });
    }

    const processorError = () => this.handleAudioProcessorError(node);
    node.addEventListener("processorerror", processorError);

    try {
      node.connect(this.audioCtx.destination);
      if (this.exiting) {
        this.disposeAudioNode(node, processorError);
        return false;
      }
      this.audioNode = node;
      this.audioNodeProcessorError = processorError;
      return this.reportAudioState();
    } catch (error) {
      this.disposeAudioNode(node, processorError);
      this.opts.onAudioState?.(false);
      throw error;
    }
  }

  private handleAudioProcessorError(node: AudioWorkletNode): void {
    if (this.exiting || this.audioNode !== node) return;
    this.disposeAudioNode(node, this.audioNodeProcessorError);
    this.reportAudioFailure("오디오 출력 오류");
  }

  private disposeAudioNode(
    node: AudioWorkletNode,
    processorError: ((event: Event) => void) | null,
  ): void {
    if (processorError) node.removeEventListener("processorerror", processorError);
    try { node.port.postMessage({ type: "reset" }); } catch { /* ignore */ }
    try { node.disconnect(); } catch { /* ignore */ }
    if (this.audioNode === node) {
      this.audioNode = null;
      this.audioNodeProcessorError = null;
    }
  }

  private reportAudioFailure(message: string): void {
    if (this.exiting) return;
    this.opts.onAudioState?.(false);
    this.opts.onAudioError?.(message);
  }

  async unlockAudio(): Promise<boolean> {
    return this.audioUnlockFlight.run(async () => {
      if (this.exiting) return false;
      this.focusCanvas();
      return this.audioGate.unlock();
    });
  }

  private reportAudioState(): boolean {
    const ready = audioSession.getSnapshot() === "running"
      && this.audioCtx?.state === "running"
      && this.audioNode !== null;
    this.opts.onAudioState?.(ready);
    return ready;
  }

  isAudioRunning(): boolean {
    return audioSession.getSnapshot() === "running"
      && this.audioCtx?.state === "running"
      && this.audioNode !== null;
  }

  private applyDisplaySize(): void {
    const width = this.opts.displayWidth;
    const height = this.opts.displayHeight;
    if (width != null && height != null) {
      this.canvas.style.setProperty("width", `var(--dos-canvas-width, ${width}px)`, "important");
      this.canvas.style.setProperty("height", `var(--dos-canvas-height, ${height}px)`, "important");
    } else {
      this.canvas.style.setProperty("width", "var(--dos-canvas-width, 100%)", "important");
      this.canvas.style.setProperty("height", "var(--dos-canvas-height, 100%)", "important");
    }
  }

  private attachListeners(): void {
    window.addEventListener("blur", this.releaseInput);
    this.canvas.addEventListener("blur", this.releaseInput);
    this.canvas.addEventListener("keydown", this.onKeyCapture, true);
    this.canvas.addEventListener("keyup", this.onKeyCapture, true);
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerUp);
    window.addEventListener("touchstart", this.onTouchStart, { passive: false, capture: true });
    window.addEventListener("touchmove", this.onTouchMove, { passive: false, capture: true });
    window.addEventListener("touchend", this.onTouchEnd, { passive: false, capture: true });
    window.addEventListener("touchcancel", this.onTouchEnd, { passive: false, capture: true });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private handleKeyCapture(e: KeyboardEvent): void {
    if (!this.ci || (e.type !== "keydown" && e.type !== "keyup")) return;
    if (e.isComposing) return;
    if (this.hotkeys.handle(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const code = browserCode(e);
    if (!code) return;
    if (e.ctrlKey && code === "F12") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === "keydown" && !e.repeat) {
        if (e.shiftKey) this.vm?.toggleStats();
        else this.vm?.toggleSettings();
      }
      return;
    }
    if (e.ctrlKey && code === "F10") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === "keydown" && !e.repeat && !this.engineSettings) this.toggleMouseCapture();
      return;
    }
    if (this.remapping && e.code && e.code !== "Unidentified" && !(e.ctrlKey && code === "F4")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.type === "keydown" && e.ctrlKey && code === "F4") {
      this.refreshDrive();
      return;
    }
    this.vm?.key(code, e.type === "keydown", e.key, e.getModifierState("AltGraph"));
  }

  private toggleMouseCapture() {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
      return;
    }
    const request = this.canvas.requestPointerLock?.();
    void request?.catch(error => console.warn("[dosbox-r] pointer lock", error));
  }

  private handlePointer(e: PointerEvent, kind: "down" | "move" | "up"): void {
    if (!this.ci) return;
    if (e.pointerType === "touch" && "TouchEvent" in window) return;
    if (Date.now() < this.suppressMouseUntil) return;
    if (document.pointerLockElement === this.canvas) {
      if (kind === "move") {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width && rect.height) this.ci.sendMouseRelativeMotion(
          e.movementX * this.canvas.width / rect.width, e.movementY * this.canvas.height / rect.height,
        );
      } else this.ci.sendMouseButton(e.button, kind === "down");
      e.preventDefault();
      return;
    }
    if (kind === "down") {
      this.focusCanvas();
      this.canvas.setPointerCapture?.(e.pointerId);
    }
    const point = this.coordsFromClient(e.clientX, e.clientY);
    if (point) this.ci.sendMouseMotion(point.x, point.y);
    if (kind !== "move") this.ci.sendMouseButton(e.button, kind === "down");
    e.preventDefault();
  }

  private coordsFromClient(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const rx = (clientX - rect.left) / rect.width;
    const ry = (clientY - rect.top) / rect.height;
    return {
      x: Math.max(0, Math.min(1, rx)),
      y: Math.max(0, Math.min(1, ry)),
    };
  }

  private focusCanvas(): void {
    try { this.canvas.focus({ preventScroll: true }); } catch { /* ignore */ }
  }

  private isInsideCanvas(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    );
  }

  private handleTouchEvent(e: TouchEvent, kind: "down" | "move" | "up"): void {
    if (isAudioUnlockTouchTarget(e.target)) return;
    if (!this.ci) return;
    const touches = Array.from(e.touches);

    if (kind === "down" && touches.length >= 1 && !this.touchStartedOnCanvas) {
      if (e.target !== this.canvas) return;
      this.touchStartedOnCanvas = this.isInsideCanvas(touches[0].clientX, touches[0].clientY);
      if (this.touchStartedOnCanvas) this.focusCanvas();
    }
    if (!this.touchStartedOnCanvas) return;

    e.preventDefault();
    this.suppressMouseUntil = Date.now() + 700;

    if (kind === "down" && touches.length === 2) {
      this.cancelLongPress();
      const p = this.coordsFromClient(touches[0].clientX, touches[0].clientY);
      if (!p) return;
      if (this.leftTouchDown) this.releaseLeftTouch();
      if (this.rightTouchActive) return;
      this.rightTouchActive = true;
      this.touchMoved = true;
      this.emitRightClick(p.x, p.y);
      return;
    }

    if (kind === "move") {
      if (touches.length !== 1 || this.rightTouchActive) return;
      const p = this.coordsFromClient(touches[0].clientX, touches[0].clientY);
      if (!p) return;
      const dist = Math.abs(p.x - this.longPressStart.x) + Math.abs(p.y - this.longPressStart.y);
      if (dist > 0.02) {
        this.cancelLongPress();
        this.touchMoved = true;
        if (!this.leftTouchDown) {
          this.ci.sendMouseMotion(this.longPressStart.x, this.longPressStart.y);
          this.ci.sendMouseButton(0, true);
          this.ci.sendMouseSync();
          this.leftTouchDown = true;
        }
      }
      if (!this.leftTouchDown) return;
      this.ci.sendMouseMotion(p.x, p.y);
      this.ci.sendMouseSync();
      return;
    }

    if (kind === "up") {
      if (touches.length === 0) {
        this.cancelLongPress();
        if (this.leftTouchDown) this.releaseLeftTouch();
        else if (!this.rightTouchActive && !this.touchMoved) {
          const touch = e.changedTouches[0];
          if (touch) {
            const p = this.coordsFromClient(touch.clientX, touch.clientY);
            if (p) this.emitLeftClick(p.x, p.y);
          }
        }
        this.rightTouchActive = false;
        this.touchStartedOnCanvas = false;
        this.touchMoved = false;
      }
      return;
    }

    if (kind === "down" && touches.length === 1 && !this.leftTouchDown && !this.rightTouchActive) {
      const p = this.coordsFromClient(touches[0].clientX, touches[0].clientY);
      if (!p) return;
      this.longPressStart = p;
      this.ci.sendMouseMotion(p.x, p.y);
      this.ci.sendMouseSync();
      this.touchMoved = false;
      this.longPressTimer = setTimeout(() => {
        if (this.rightTouchActive || this.leftTouchDown || this.touchMoved) return;
        this.rightTouchActive = true;
        this.touchMoved = true;
        this.emitRightClick(p.x, p.y);
      }, 550);
    }
  }

  private cancelLongPress(): void {
    if (!this.longPressTimer) return;
    clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

  private releaseLeftTouch(): void {
    const ci = this.ci;
    if (!ci || !this.leftTouchDown) return;
    ci.sendMouseButton(0, false);
    ci.sendMouseSync();
    this.leftTouchDown = false;
  }

  private emitRightClick(x: number, y: number): void {
    this.emitClick(2, x, y);
  }

  private emitLeftClick(x: number, y: number): void {
    this.emitClick(0, x, y);
  }

  private emitClick(button: number, x: number, y: number): void {
    const ci = this.ci;
    if (!ci) return;
    ci.sendMouseMotion(x, y);
    ci.sendMouseButton(button, true);
    ci.sendMouseSync();
    const timer = setTimeout(() => {
      this.clickReleaseTimers.delete(timer);
      if (!this.ci) return;
      this.ci.sendMouseButton(button, false);
      this.ci.sendMouseSync();
    }, 60);
    this.clickReleaseTimers.add(timer);
  }

  sendKeyDown(scancode: number): void { this.ci?.sendKeyEvent(scancode, true); }
  sendKeyUp(scancode: number): void { this.ci?.sendKeyEvent(scancode, false); }
  sendKeyTap(scancode: number): void { this.ci?.simulateKeyPress(scancode); }

  setCycles(value: number): void { this.vm?.setCycles(value); }
  refreshDrive(): void { this.vm?.refresh("C"); }

  async mountMedia(drive: MediaDrive, file: File) {
    if (!this.vm || this.exiting) throw new Error("에뮬레이터가 준비되지 않았습니다.");
    return this.vm.mountMedia(drive, file);
  }

  async ejectMedia(drive: MediaDrive) {
    if (!this.vm || this.exiting) throw new Error("에뮬레이터가 준비되지 않았습니다.");
    await this.vm.ejectMedia(drive);
  }

  async exportFloppy(drive: "A" | "B") {
    if (!this.vm || this.exiting) throw new Error("에뮬레이터가 준비되지 않았습니다.");
    return this.vm.exportFloppy(drive);
  }

  get commandInterface(): CommandInterface | null { return this.ci; }

  setPlayback(mode: "normal" | "paused" | "fast") {
    this.vm?.pause(mode === "paused");
    this.vm?.fastForward(mode === "fast");
  }

  applyMapper(text: string | null) {
    if (!this.vm || !this.ci) throw new Error("아직 DOS가 준비되지 않았습니다.");
    const { keys, warnings } = text === null ? { keys: {}, warnings: [] } : parseMapper(text);
    const count = Object.keys(keys).length;
    if (text !== null && count === 0) throw new Error("적용 가능한 키 설정이 없습니다.");
    this.releaseInput();
    this.detachControls?.();
    this.remapping = count > 0;
    this.detachControls = attachControls(this.vm, this.canvas, { keyboard: this.remapping, keys });
    return { count, skipped: warnings.length };
  }

  async downloadScreenshot() {
    if (!this.vm) return;
    const bytes = await this.vm.screenshot();
    this.download(new Blob([new Uint8Array(bytes)], { type: "image/png" }), "DOSBOX-R-" + Date.now() + ".png");
  }

  private download(blob: Blob, filename: string) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  setBoxDrawing(enabled: boolean): void { this.vm?.setBoxDrawing(enabled); }
  setCodePage(page: 437 | 949): void { this.vm?.setCodePage(page); }
  typeText(text: string): void { this.vm?.typeText(text); }

  focusInput(): void {
    if (!this.exiting) this.focusCanvas();
  }

  async destroy(): Promise<void> {
    this.exiting = true;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.detachControls?.();
    window.removeEventListener("blur", this.releaseInput);
    this.canvas.removeEventListener("blur", this.releaseInput);
    this.audioSessionUnsubscribe?.();
    this.audioSessionUnsubscribe = null;
    this.cancelLongPress();
    for (const timer of this.clickReleaseTimers) clearTimeout(timer);
    this.clickReleaseTimers.clear();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.canvas.removeEventListener("keydown", this.onKeyCapture, true);
    this.canvas.removeEventListener("keyup", this.onKeyCapture, true);
    window.removeEventListener("touchstart", this.onTouchStart, true);
    window.removeEventListener("touchmove", this.onTouchMove, true);
    window.removeEventListener("touchend", this.onTouchEnd, true);
    window.removeEventListener("touchcancel", this.onTouchEnd, true);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
    this.canvas.removeEventListener("wheel", this.onWheel);
    if (this.audioNode) {
      this.disposeAudioNode(this.audioNode, this.audioNodeProcessorError);
    }
    this.opts.onAudioState?.(false);
    this.audioCtx = null;
    if (this.ci) {
      try { await this.ci.exit(); } catch { /* ignore */ }
      this.ci = null;
    }
    else this.vm?.destroy();
    this.vm = null;
  }
}
