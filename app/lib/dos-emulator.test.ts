import { strToU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioSession } from "./audio-session";
import type { CommandInterface, DosEmulator, DosEmulatorOpts } from "./dos-emulator";
import { SC } from "./dos-keymap";
import { readOverlay } from "./dos-overlay";

// Exercise the real SDK, including its drive mapping, message dispatch, and
// cancellation. Only the worker and browser APIs are replaced.
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message: string }) => void;
  postMessage = vi.fn<(message: { type: string; id?: number }) => void>();
  terminate = vi.fn();

  constructor(readonly url: string, readonly options: WorkerOptions) {
    FakeWorker.instances.push(this);
  }

  emit(data: unknown) {
    this.onmessage?.({ data });
  }

  get messages() {
    return this.postMessage.mock.calls.map(([data]) => data);
  }
}

class FakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  sampleRate = 44100;
  currentTime = 0;
  destination = {} as AudioDestinationNode;
  addModule = vi.fn<() => Promise<void>>(async () => undefined);
  audioWorklet = { addModule: this.addModule };
  onResume: (() => Promise<void>) | null = null;
  resume = vi.fn(async () => {
    await this.onResume?.();
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
    this.dispatchEvent(new Event("statechange"));
  });
  close = vi.fn(async () => {
    this.state = "closed";
    this.dispatchEvent(new Event("statechange"));
  });
}

class FakeAudioWorkletNode extends EventTarget {
  static instances: FakeAudioWorkletNode[] = [];
  port = { postMessage: vi.fn() };
  parameters = new Map([["volume", { setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() }]]);
  connect = vi.fn();
  disconnect = vi.fn();

  constructor(readonly context: AudioContext) {
    super();
    FakeAudioWorkletNode.instances.push(this);
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

let audioSession: AudioSession;
let DosEmulatorClass: typeof import("./dos-emulator").DosEmulator;
let context: FakeAudioContext;
const emulators: DosEmulator[] = [];

beforeEach(async () => {
  vi.resetModules();
  ({ audioSession } = await import("./audio-session"));
  ({ DosEmulator: DosEmulatorClass } = await import("./dos-emulator"));
  context = new FakeAudioContext();
  vi.stubGlobal("AudioContext", class { constructor() { return context; } });
  vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", { baseURI: "https://dosbox.example/" });
  vi.stubGlobal("ImageData", class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
});

afterEach(async () => {
  for (const emu of emulators.splice(0)) await emu.destroy();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeWorker.instances = [];
  FakeAudioWorkletNode.instances = [];
});

function start(overrides: Partial<DosEmulatorOpts> = {}) {
  const putImageData = vi.fn();
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: Object.assign(new EventTarget(), { defaultView: window, activeElement: null }),
    width: 640, height: 480,
    focus: vi.fn(),
    style: { setProperty: vi.fn() },
    getContext: () => ({ putImageData }),
    getBoundingClientRect: () => ({
      top: 0, left: 0, bottom: 480, right: 640, width: 640, height: 480,
    }),
  });
  const ready = deferred<CommandInterface>();
  const callbacks = {
    onReady: vi.fn(ready.resolve),
    onRuntimeReady: vi.fn(),
    onFirstFrame: vi.fn(),
    onFrameSize: vi.fn(),
    onError: vi.fn(),
    onAudioState: vi.fn(),
    onAudioError: vi.fn(),
  };
  const emulator = new DosEmulatorClass({
    canvas: canvas as unknown as HTMLCanvasElement,
    config: "[emulator]\ncycles=10000",
    driveUrl: "/api/dos/fs",
    ...callbacks,
    ...overrides,
  });
  emulators.push(emulator);
  const worker = FakeWorker.instances.at(-1)!;
  return { ...callbacks, worker, canvas, putImageData, emulator, ready: ready.promise };
}

async function boot(overrides: Partial<DosEmulatorOpts> = {}) {
  const vm = start(overrides);
  vm.worker.emit({ type: "ready", warnings: [] });
  return { ...vm, ci: await vm.ready };
}

describe("DOSBox-R lifecycle", () => {
  it("boots the remote C: drive with its overlay and waits for worker startup", async () => {
    const overlay = { files: [{ path: "A.SAV", bytes: strToU8("hi") }], deleted: [], directories: [] };
    const vm = start({ overlay });
    expect(vm.worker.url).toMatch(/^\/dosbox-r\/worker\.js\?v=.+/);
    expect(vm.worker.options.type).toBe("module");
    expect(vm.worker.messages).toMatchObject([{
      type: "boot", config: "[emulator]\ncycles=10000",
      drives: [{ drive: 2, url: "https://dosbox.example/api/dos/fs", overlay }],
    }]);
    expect(vm.emulator.commandInterface).toBeNull();
    expect(vm.onReady).not.toHaveBeenCalled();
    vm.worker.emit({ type: "ready", warnings: [] });
    expect(await vm.ready).toBe(vm.emulator.commandInterface);
    expect(vm.onRuntimeReady).toHaveBeenCalledTimes(1);
    expect(vm.canvas.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(context.resume).not.toHaveBeenCalled();
  });

  it("renders and acknowledges each frame, reporting size changes and the first frame only once", async () => {
    const vm = await boot();
    const onFrame = vi.fn();
    vm.ci.events().onFrame(onFrame);
    for (const width of [2, 2, 3]) {
      vm.worker.emit({ type: "frame", width, height: 1, pixels: new Uint8ClampedArray(width * 4) });
    }
    expect(vm.canvas.width).toBe(3);
    expect(vm.putImageData).toHaveBeenCalledTimes(3);
    expect(vm.worker.messages.filter(m => m.type === "rendered")).toHaveLength(3);
    expect(onFrame).toHaveBeenCalledTimes(3);
    expect(vm.onFrameSize.mock.calls).toEqual([[2, 1], [3, 1]]);
    expect(vm.onFirstFrame).toHaveBeenCalledTimes(1);
  });

  it("persists only worker snapshot changes, including deleted files and empty directories", async () => {
    const { worker, ci } = await boot();
    const persist = ci.persist(true);
    const request = worker.messages.at(-1)!;
    expect(request).toMatchObject({ type: "snapshot", drive: 2 });
    const state = {
      files: [{ path: "GAME/LEVEL.SAV", bytes: strToU8("new") }],
      directories: ["EMPTY"],
      deleted: ["OLD.SAV"],
    };
    worker.emit({ type: "snapshot", id: request.id, state });
    const bytes = await persist;
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(readOverlay(bytes as Uint8Array)).toEqual(state);

    const empty = ci.persist(true);
    worker.emit({
      type: "snapshot", id: worker.messages.at(-1)!.id,
      state: { files: [], deleted: [], directories: [] },
    });
    await expect(empty).resolves.toBeNull();
  });

  it("stops the worker and rejects pending snapshots on teardown", async () => {
    const { worker, ci, emulator } = await boot();
    const onExit = vi.fn();
    ci.events().onExit(onExit);
    const save = expect(ci.persist(true)).rejects.toThrow("VM stopped");
    await emulator.destroy();
    await save;
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(emulator.commandInterface).toBeNull();
  });

  it("does not report a failed boot after an intentional shutdown", async () => {
    const vm = start();
    await vm.emulator.destroy();
    vm.worker.emit({ type: "ready", warnings: [] });
    await Promise.resolve();
    expect(vm.onReady).not.toHaveBeenCalled();
    expect(vm.onError).not.toHaveBeenCalled();
    expect(vm.worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("reports a failed worker boot once without attaching input", async () => {
    const vm = start();
    vm.worker.onerror?.({ message: "boot failed" });
    await vi.waitFor(() => expect(vm.onError).toHaveBeenCalledWith(new Error("boot failed")));
    expect(vm.onError).toHaveBeenCalledTimes(1);
    expect(vm.onReady).not.toHaveBeenCalled();
    expect(vm.canvas.focus).not.toHaveBeenCalled();
    expect(vm.worker.terminate).toHaveBeenCalledTimes(1);
  });

  it("forwards runtime errors only while active", async () => {
    const vm = await boot();
    vm.worker.emit({ type: "error", message: "runtime failed" });
    await vm.emulator.destroy();
    vm.worker.emit({ type: "error", message: "late error" });
    expect(vm.onError).toHaveBeenCalledTimes(1);
    expect(vm.onError).toHaveBeenCalledWith(new Error("runtime failed"));
  });
});

function keyboard(type: "keydown" | "keyup", code: string, key: string, extra = {}) {
  return Object.assign(new Event(type, { cancelable: true }), {
    code, key, getModifierState: () => false, ...extra,
  });
}

function touch(type: string, target: EventTarget, points: Array<[number, number]>) {
  const touches = points.map(([clientX, clientY]) => ({ clientX, clientY }));
  const event = Object.assign(new Event(type, { cancelable: true }), {
    touches, changedTouches: [{ clientX: 160, clientY: 120 }],
  });
  Object.defineProperty(event, "target", { value: target });
  window.dispatchEvent(event);
  return event;
}

describe("DOSBox-R controls", () => {
  it("applies local mapper files to physical input and keeps guest text and host shortcuts separate", async () => {
    const settings = vi.fn();
    const { worker, emulator, canvas } = await boot({ shortcuts: { settings, cycles: vi.fn(), media: vi.fn() } });
    expect(emulator.applyMapper('key_b "key 4"')).toEqual({ count: 1, skipped: 0 });
    canvas.dispatchEvent(keyboard("keydown", "KeyA", "a"));
    canvas.dispatchEvent(keyboard("keyup", "KeyA", "a"));
    expect(worker.messages.slice(-2)).toMatchObject([{ code: "KeyB", down: true }, { code: "KeyB", down: false }]);
    canvas.dispatchEvent(keyboard("keydown", "F12", "F12"));
    canvas.dispatchEvent(keyboard("keydown", "KeyC", "c"));
    expect(settings).toHaveBeenCalledOnce();
    expect(emulator.applyMapper(null).count).toBe(0);
    emulator.setCodePage(949);
    emulator.typeText("한글");
    expect(worker.messages.slice(-2)).toEqual([{ type: "page", value: 949 }, { type: "text", value: "한글" }]);
    emulator.setPlayback("fast");
    expect(worker.messages.at(-1)).toEqual({ type: "turbo", enabled: true });
  });

  it("restores focus without input and ignores focus requests after teardown", async () => {
    const { worker, emulator, canvas } = await boot();
    canvas.focus.mockClear();
    emulator.focusInput();
    expect(canvas.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(worker.messages).toHaveLength(1);
    await emulator.destroy();
    emulator.focusInput();
    expect(canvas.focus).toHaveBeenCalledTimes(1);
  });

  it("forwards physical and virtual keys, suppresses repeat and releases input on blur", async () => {
    const { worker, canvas, emulator } = await boot();
    const down = keyboard("keydown", "KeyA", "a");
    canvas.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    canvas.dispatchEvent(keyboard("keydown", "KeyA", "a", { repeat: true }));
    canvas.dispatchEvent(keyboard("keyup", "KeyA", "a"));
    emulator.sendKeyTap(SC.ENTER);
    emulator.sendKeyDown(SC.CTRL);
    emulator.sendKeyUp(SC.CTRL);
    window.dispatchEvent(new Event("blur"));
    expect(worker.messages.slice(1)).toMatchObject([
      { type: "key", code: "KeyA", key: "a", down: true },
      { type: "key", code: "KeyA", key: "a", down: false },
      { type: "key", code: "Enter", down: true },
      { type: "key", code: "Enter", down: false },
      { type: "key", code: "ControlLeft", down: true },
      { type: "key", code: "ControlLeft", down: false },
      { type: "release" },
    ]);
    await emulator.destroy();
    const late = keyboard("keydown", "KeyA", "a");
    canvas.dispatchEvent(late);
    expect(late.defaultPrevented).toBe(false);
  });

  it("keeps the wheel in the host until DOSCONFIG opens and toggles the guest UI and statistics", async () => {
    const { worker, canvas } = await boot();
    const wheel = () => Object.assign(new Event("wheel", { cancelable: true }), { deltaY: -32 });
    canvas.dispatchEvent(wheel());
    canvas.dispatchEvent(keyboard("keydown", "F12", "F12", { ctrlKey: true }));
    worker.emit({ type: "setup", open: true });
    const captured = wheel();
    canvas.dispatchEvent(captured);
    expect(captured.defaultPrevented).toBe(true);
    worker.emit({ type: "setup", open: false });
    canvas.dispatchEvent(wheel());
    canvas.dispatchEvent(keyboard("keydown", "F12", "F12", { ctrlKey: true, shiftKey: true }));
    expect(worker.messages.slice(1)).toEqual([
      { type: "setup" }, { type: "wheel", notches: 1 }, { type: "stats" },
    ]);
  });

  it("toggles pointer lock with Ctrl+F10 and uses relative guest movement while locked", async () => {
    const { worker, canvas } = await boot();
    const request = vi.fn();
    const release = vi.fn();
    Object.assign(canvas, { requestPointerLock: request });
    Object.assign(document, { exitPointerLock: release });
    canvas.dispatchEvent(keyboard("keydown", "F10", "F10", { ctrlKey: true }));
    expect(request).toHaveBeenCalledTimes(1);
    Object.assign(document, { pointerLockElement: canvas });
    canvas.dispatchEvent(Object.assign(new Event("pointermove"), { movementX: 7, movementY: -3 }));
    expect(worker.messages.at(-1)).toEqual({ type: "relative", x: 7, y: -3 });
    canvas.dispatchEvent(keyboard("keydown", "F10", "F10", { ctrlKey: true }));
    expect(release).toHaveBeenCalledTimes(1);
    Object.assign(document, { pointerLockElement: null });
  });

  it("refreshes C: with Ctrl+F4 and updates cycles in the live VM", async () => {
    const { worker, canvas, emulator } = await boot();
    canvas.dispatchEvent(keyboard("keydown", "F4", "F4", { ctrlKey: true }));
    emulator.setCycles(14000);
    expect(worker.messages.slice(1)).toEqual([
      { type: "refresh", drive: 2 },
      { type: "cycles", value: 14000 },
    ]);
  });

  it("leaves audio-unlock and dialog touches alone, sending canvas taps as left clicks", async () => {
    const { worker, canvas } = await boot();
    vi.useFakeTimers();
    const overlay = Object.assign(new EventTarget(), {
      closest: (s: string) => s === "[data-dos-audio-unlock]" ? {} : null,
    });
    canvas.focus.mockClear();
    expect(touch("touchstart", new EventTarget(), [[160, 120]]).defaultPrevented).toBe(false);
    expect(touch("touchstart", overlay, [[160, 120]]).defaultPrevented).toBe(false);
    expect(canvas.focus).not.toHaveBeenCalled();
    expect(worker.messages).toHaveLength(1);
    expect(touch("touchstart", canvas, [[160, 120]]).defaultPrevented).toBe(true);
    touch("touchend", canvas, []);
    vi.advanceTimersByTime(60);
    expect(canvas.focus).toHaveBeenCalledTimes(1);
    expect(worker.messages).toContainEqual({ type: "move", x: 0.25, y: 0.25 });
    expect(worker.messages.slice(-2)).toEqual([
      { type: "button", button: 0, down: true },
      { type: "button", button: 0, down: false },
    ]);
  });

  it("sends one right-click for a long press and cancels pending clicks on destruction", async () => {
    const { worker, canvas, emulator } = await boot();
    vi.useFakeTimers();
    touch("touchstart", canvas, [[160, 120]]);
    vi.advanceTimersByTime(610);
    touch("touchend", canvas, []);
    expect(worker.messages.filter(m => m.type === "button")).toEqual([
      { type: "button", button: 2, down: true },
      { type: "button", button: 2, down: false },
    ]);
    touch("touchstart", canvas, [[160, 120]]);
    await emulator.destroy();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("DOSBox-R audio output lifecycle", () => {
  it("serializes automatic attachment and explicit unlock without a second resume", async () => {
    const load = deferred<void>();
    context.addModule.mockReturnValueOnce(load.promise);
    await audioSession.unlock();
    const vm = start();
    vm.worker.emit({ type: "ready", warnings: [] });
    await vi.waitFor(() => expect(context.addModule).toHaveBeenCalledTimes(1));
    const unlock = vm.emulator.unlockAudio();
    load.resolve();
    await vm.ready;
    await expect(unlock).resolves.toBe(true);
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.addModule).toHaveBeenCalledTimes(1);
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
    expect(FakeAudioWorkletNode.instances[0].connect).toHaveBeenCalledTimes(1);
  });

  it("never reports ready when a worklet fails to connect", async () => {
    class FailingNode extends FakeAudioWorkletNode {
      connect = vi.fn(() => { throw new Error("connect failed"); });
    }
    vi.stubGlobal("AudioWorkletNode", FailingNode);
    await audioSession.unlock();
    const vm = await boot();
    const node = FakeAudioWorkletNode.instances[0];
    expect(vm.emulator.isAudioRunning()).toBe(false);
    expect(vm.onAudioState).not.toHaveBeenCalledWith(true);
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    expect(node.disconnect).toHaveBeenCalledTimes(1);
  });

  it("suppresses readiness when destroyed during worklet startup", async () => {
    const load = deferred<void>();
    context.addModule.mockReturnValueOnce(load.promise);
    await audioSession.unlock();
    const vm = start();
    vm.worker.emit({ type: "ready", warnings: [] });
    await vi.waitFor(() => expect(context.addModule).toHaveBeenCalledTimes(1));
    await vm.emulator.destroy();
    load.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(vm.onReady).not.toHaveBeenCalled();
    expect(vm.onAudioState).not.toHaveBeenCalledWith(true);
    expect(FakeAudioWorkletNode.instances).toHaveLength(0);
  });

  it("reports an automatic attachment failure and allows a successful retry", async () => {
    context.addModule.mockRejectedValueOnce(new Error("worklet failed"));
    await audioSession.unlock();
    const vm = await boot();
    expect(vm.onAudioState).toHaveBeenCalledWith(false);
    expect(vm.onAudioError).toHaveBeenCalledWith("오디오 출력 준비 실패");
    expect(vm.onReady).toHaveBeenCalledTimes(1);
    await expect(vm.emulator.unlockAudio()).resolves.toBe(true);
    expect(vm.emulator.isAudioRunning()).toBe(true);
  });

  it("connects the VM directly to the worklet only during playback", async () => {
    const { worker, emulator, ci } = await boot();
    expect(ci.soundFrequency()).toBe(44100);
    expect(worker.messages.some(message => message.type === "audioPort")).toBe(false);
    await emulator.unlockAudio();
    const node = FakeAudioWorkletNode.instances[0];
    expect(node.context).toBe(audioSession.getContext());
    expect(node.port.postMessage).toHaveBeenCalledWith(
      { type: "connect", port: expect.any(MessagePort) }, [expect.any(MessagePort)]);
    expect(worker.messages.at(-1)).toMatchObject({ type: "audioPort", port: expect.any(MessagePort) });
    await context.suspend();
    expect(worker.messages.at(-1)).toEqual({ type: "audioPort", port: null });
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    await emulator.unlockAudio();
    expect(worker.messages.at(-1)).toMatchObject({ type: "audioPort", port: expect.any(MessagePort) });
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
  });

  it("starts at the stored volume and ramps level changes on the audio clock", async () => {
    const { emulator } = await boot();
    emulator.setVolume(0.35);
    await emulator.unlockAudio();
    const level = FakeAudioWorkletNode.instances[0].parameters.get("volume")!;
    expect(level.setValueAtTime).toHaveBeenCalledWith(0.35, 0);
    context.currentTime = 1.5;
    emulator.setVolume(0);
    expect(level.setTargetAtTime).toHaveBeenCalledWith(0, 1.5, 0.008);
  });

  it("hands a pending explicit unlock to the replacement emulator", async () => {
    const resume = deferred<void>();
    context.onResume = () => resume.promise;
    const first = await boot();
    const unlock = first.emulator.unlockAudio();
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledTimes(1));
    await first.emulator.destroy();
    const second = await boot();
    resume.resolve();
    await expect(unlock).resolves.toBe(false);
    await vi.waitFor(() => expect(second.onAudioState).toHaveBeenCalledWith(true));
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
  });

  it("disposes a failed processor and ignores later errors after teardown", async () => {
    await audioSession.unlock();
    const vm = await boot();
    const node = FakeAudioWorkletNode.instances[0];
    node.dispatchEvent(new Event("processorerror"));
    expect(vm.emulator.isAudioRunning()).toBe(false);
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    expect(node.disconnect).toHaveBeenCalledTimes(1);
    expect(vm.onAudioState).toHaveBeenLastCalledWith(false);
    expect(vm.onAudioError).toHaveBeenCalledWith("오디오 출력 오류");
    await vm.emulator.destroy();
    node.dispatchEvent(new Event("processorerror"));
    expect(vm.onAudioError).toHaveBeenCalledTimes(1);
  });

  it("disconnects the old worklet but keeps its shared context across VM restarts", async () => {
    const first = await boot();
    await first.emulator.unlockAudio();
    const node = FakeAudioWorkletNode.instances[0];
    await first.emulator.destroy();
    node.dispatchEvent(new Event("processorerror"));
    expect(first.onAudioError).not.toHaveBeenCalled();
    expect(node.disconnect).toHaveBeenCalledTimes(1);
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    const second = await boot();
    expect(second.emulator.isAudioRunning()).toBe(true);
    expect(FakeAudioWorkletNode.instances[1].context).toBe(node.context);
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(context.close).not.toHaveBeenCalled();
  });
});
