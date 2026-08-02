import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioSession } from "./audio-session";
import type { DosAudioGate } from "./dos-audio-gate";
import type { CommandInterface, DosEmulator } from "./dos-emulator";
import type { SingleFlight } from "./single-flight";

class FakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  sampleRate = 44100;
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
  connect = vi.fn();
  disconnect = vi.fn();

  constructor(..._args: unknown[]) {
    super();
    FakeAudioWorkletNode.instances.push(this);
  }
}

let audioSession: AudioSession;
let DosAudioGateClass: typeof import("./dos-audio-gate").DosAudioGate;
let DosEmulatorClass: typeof import("./dos-emulator").DosEmulator;
let SingleFlightClass: typeof import("./single-flight").SingleFlight;

type EmulatorInternals = {
  audioChannels: number;
  audioCtx: AudioContext | null;
  audioGate: DosAudioGate;
  audioNode: AudioWorkletNode | null;
  audioSetupFlight: SingleFlight<boolean>;
  audioSourceRate: number;
  audioUnlockFlight: SingleFlight<boolean>;
  exiting: boolean;
  focusCanvas: () => void;
  opts: {
    onAudioError?: (message: string) => void;
    onAudioState?: (ready: boolean) => void;
  };
  resampleRatio: number;
  resumeLegacyAudioOutput: () => void;
  isAudioRunning: () => boolean;
  setupAudio: (sourceRate: number) => Promise<boolean>;
  unlockAudio: () => Promise<boolean>;
};

type BootInternals = {
  audioGate: { attachIfUnlocked: () => Promise<boolean> };
  attachListeners: () => void;
  boot: () => Promise<void>;
  canvas: HTMLCanvasElement;
  createCommandInterface: () => CommandInterface;
  exiting: boolean;
  focusCanvas: () => void;
  module: unknown;
  mountDrive: () => Promise<void>;
  opts: {
    bundle: Uint8Array;
    canvas: HTMLCanvasElement;
    config: string;
    onError?: (error: unknown) => void;
    onAudioError?: (message: string) => void;
    onAudioState?: (ready: boolean) => void;
    onReady?: (ci: CommandInterface) => void;
  };
};

function makeEmulator(
  onAudioState?: (ready: boolean) => void,
  onAudioError?: (message: string) => void,
): EmulatorInternals {
  const emulator = Object.create(DosEmulatorClass.prototype) as EmulatorInternals;
  Object.assign(emulator, {
    audioChannels: 1,
    audioCtx: null,
    audioNode: null,
    audioSetupFlight: new SingleFlightClass<boolean>(),
    audioSourceRate: 44100,
    audioUnlockFlight: new SingleFlightClass<boolean>(),
    exiting: false,
    focusCanvas: vi.fn(),
    opts: { onAudioError, onAudioState },
    resampleRatio: 1,
    resumeLegacyAudioOutput: vi.fn(),
  });
  emulator.audioGate = new DosAudioGateClass(
    audioSession,
    () => emulator.setupAudio(emulator.audioSourceRate),
    () => emulator.resumeLegacyAudioOutput(),
  );
  return emulator;
}

function makeBootEmulator(overrides: Partial<BootInternals>): BootInternals {
  return Object.assign(
    Object.create(DosEmulatorClass.prototype),
    {
      audioGate: { attachIfUnlocked: async () => false },
      attachListeners: vi.fn(),
      canvas: {} as HTMLCanvasElement,
      createCommandInterface: () => ({} as CommandInterface),
      exiting: false,
      focusCanvas: vi.fn(),
      module: null,
      mountDrive: vi.fn(async () => undefined),
      opts: {
        bundle: new Uint8Array(),
        canvas: {} as HTMLCanvasElement,
        config: "",
      },
    },
    overrides,
  ) as BootInternals;
}

function makeCanvas(): HTMLCanvasElement {
  return {
    addEventListener: vi.fn(),
    focus: vi.fn(),
    getBoundingClientRect: () => ({
      bottom: 480,
      height: 480,
      left: 0,
      right: 640,
      top: 0,
      width: 640,
      x: 0,
      y: 0,
      toJSON: () => undefined,
    }),
    height: 480,
    removeEventListener: vi.fn(),
    style: {
      imageRendering: "auto",
      setProperty: vi.fn(),
    },
    width: 640,
  } as unknown as HTMLCanvasElement;
}

function makeModule() {
  return {
    FS: {
      isDir: vi.fn(),
      isFile: vi.fn(),
      mkdir: vi.fn(),
      mkdirTree: vi.fn(),
      readFile: vi.fn(),
      readdir: vi.fn(() => [".", ".."]),
      stat: vi.fn(),
      writeFile: vi.fn(),
    },
    HEAPF32: new Float32Array(),
    callMain: vi.fn(),
    ccall: vi.fn(),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function makeLegacyAudioContext() {
  const context = {
    state: "suspended" as AudioContextState,
    resume: vi.fn(async () => {
      context.state = "running";
    }),
    close: vi.fn(async () => {
      context.state = "closed";
    }),
  };
  return context;
}

function makeTouchEvent(target: EventTarget) {
  const cancelable = true;
  let defaultPrevented = false;
  const event = {
    cancelable,
    changedTouches: [],
    get defaultPrevented() { return defaultPrevented; },
    preventDefault: vi.fn(() => {
      if (cancelable) defaultPrevented = true;
    }),
    target,
    touches: [{ clientX: 120, clientY: 80 }],
  };
  return event as unknown as TouchEvent & { defaultPrevented: boolean };
}

beforeEach(async () => {
  vi.resetModules();
  ({ audioSession } = await import("./audio-session"));
  ({ DosAudioGate: DosAudioGateClass } = await import("./dos-audio-gate"));
  ({ DosEmulator: DosEmulatorClass } = await import("./dos-emulator"));
  ({ SingleFlight: SingleFlightClass } = await import("./single-flight"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  FakeAudioWorkletNode.instances = [];
});

describe("DosEmulator input focus", () => {
  it("focuses its canvas without sending emulator input", () => {
    const canvas = makeCanvas();
    const ci = {
      sendKeyEvent: vi.fn(),
      sendMouseButton: vi.fn(),
      sendMouseMotion: vi.fn(),
      sendMouseRelativeMotion: vi.fn(),
      sendMouseSync: vi.fn(),
      simulateKeyPress: vi.fn(),
    };
    const emulator = Object.assign(Object.create(DosEmulatorClass.prototype), {
      canvas,
      ci,
    }) as { focusInput: () => void };

    emulator.focusInput();

    expect(canvas.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(ci.simulateKeyPress).not.toHaveBeenCalled();
    expect(ci.sendKeyEvent).not.toHaveBeenCalled();
    expect(ci.sendMouseMotion).not.toHaveBeenCalled();
    expect(ci.sendMouseRelativeMotion).not.toHaveBeenCalled();
    expect(ci.sendMouseButton).not.toHaveBeenCalled();
    expect(ci.sendMouseSync).not.toHaveBeenCalled();
  });

  it("does not focus after exit begins", () => {
    const canvas = makeCanvas();
    const emulator = Object.assign(Object.create(DosEmulatorClass.prototype), {
      canvas,
      exiting: true,
    }) as { focusInput: () => void };

    emulator.focusInput();

    expect(canvas.focus).not.toHaveBeenCalled();
  });
});

describe("DosEmulator audio output lifecycle", () => {
  it("serializes concurrent attachment and explicit unlock without a second resume", async () => {
    let resolveModule!: () => void;
    const moduleLoaded = new Promise<void>((resolve) => { resolveModule = resolve; });
    const context = new FakeAudioContext();
    context.addModule.mockReturnValue(moduleLoaded);
    vi.stubGlobal("AudioContext", class { constructor() { return context; } });
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);

    await audioSession.unlock();
    const emulator = makeEmulator();
    const attach = emulator.audioGate.attachIfUnlocked();
    const unlock = emulator.unlockAudio();
    await Promise.resolve();
    await Promise.resolve();

    expect(context.addModule).toHaveBeenCalledTimes(1);
    expect(context.resume).toHaveBeenCalledTimes(1);

    resolveModule();
    await expect(Promise.all([attach, unlock])).resolves.toEqual([true, true]);
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
    expect(FakeAudioWorkletNode.instances[0].connect).toHaveBeenCalledTimes(1);
  });

  it("does not report ready when connecting a new worklet node fails", async () => {
    const context = new FakeAudioContext();
    vi.stubGlobal("AudioContext", class { constructor() { return context; } });
    context.addModule.mockResolvedValueOnce(undefined);
    const onAudioState = vi.fn();
    class FailingAudioWorkletNode extends FakeAudioWorkletNode {
      connect = vi.fn(() => { throw new Error("connect failed"); });
    }
    vi.stubGlobal("AudioWorkletNode", FailingAudioWorkletNode);
    const emulator = makeEmulator(onAudioState);

    await expect(emulator.setupAudio(44100)).rejects.toThrow("connect failed");
    expect(emulator.isAudioRunning()).toBe(false);
    expect(onAudioState).not.toHaveBeenCalledWith(true);
    expect(FakeAudioWorkletNode.instances[0].port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    expect(FakeAudioWorkletNode.instances[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it("does not report ready after destruction while a previously unlocked output attachment is pending", async () => {
    let resolveAttachment!: (ready: boolean) => void;
    const attachment = new Promise<boolean>((resolve) => { resolveAttachment = resolve; });
    let markAttachmentStarted!: () => void;
    const attachmentStarted = new Promise<void>((resolve) => { markAttachmentStarted = resolve; });
    const module = {
      FS: { writeFile: vi.fn() },
      callMain: vi.fn(),
    };
    let routeEmulatorReady = false;
    const onReady = vi.fn(() => { routeEmulatorReady = true; });
    const emulator = makeBootEmulator({
      audioGate: {
        attachIfUnlocked: () => {
          markAttachmentStarted();
          return attachment;
        },
      },
      opts: {
        bundle: new Uint8Array(),
        canvas: {} as HTMLCanvasElement,
        config: "",
        onReady,
      },
    });
    vi.stubGlobal("window", {
      createDosbox: vi.fn(async () => module),
    });

    const boot = emulator.boot();
    await attachmentStarted;
    emulator.exiting = true;
    resolveAttachment(true);
    await boot;

    expect(routeEmulatorReady).toBe(false);
    expect(onReady).not.toHaveBeenCalled();
  });

  it("reports an automatic attachment failure but still becomes ready for retry", async () => {
    const module = {
      FS: { writeFile: vi.fn() },
      callMain: vi.fn(),
    };
    const onAudioError = vi.fn();
    const onAudioState = vi.fn();
    const onReady = vi.fn();
    const emulator = makeBootEmulator({
      audioGate: {
        attachIfUnlocked: vi.fn(async () => {
          throw new Error("worklet module failed");
        }),
      },
      opts: {
        bundle: new Uint8Array(),
        canvas: {} as HTMLCanvasElement,
        config: "",
        onAudioError,
        onAudioState,
        onReady,
      },
    });
    vi.stubGlobal("window", {
      createDosbox: vi.fn(async () => module),
    });

    await expect(emulator.boot()).resolves.toBeUndefined();

    expect(module.callMain).toHaveBeenCalledTimes(1);
    expect(onAudioState).toHaveBeenCalledWith(false);
    expect(onAudioError).toHaveBeenCalledWith("오디오 출력 준비 실패");
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("uses the document audio context as the SDL mixer clock before startup", async () => {
    const sharedContext = new FakeAudioContext();
    const unexpectedContext = new FakeAudioContext();
    let contextConstructions = 0;
    vi.stubGlobal("AudioContext", class {
      constructor() {
        contextConstructions += 1;
        return contextConstructions === 1 ? sharedContext : unexpectedContext;
      }
    });

    const module = {
      ...makeModule(),
      SDL: {
        audio: { queueNewAudioData: vi.fn() },
        audioContext: undefined as AudioContext | undefined,
        defaults: {},
        openAudioContext: vi.fn(),
      },
    };
    module.callMain.mockImplementation(() => {
      module.SDL.audioContext ??= new AudioContext();
    });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      createDosbox: vi.fn(async () => module),
      removeEventListener: vi.fn(),
    });

    const ready = deferred<CommandInterface>();
    const emulator = new DosEmulatorClass({
      bundle: zipSync({}),
      canvas: makeCanvas(),
      config: "",
      onReady: ready.resolve,
    });
    await ready.promise;

    const sessionContext = audioSession.getContext();
    expect(module.SDL.audioContext).toBe(sessionContext);
    expect(sessionContext).toBe(sharedContext);
    expect(contextConstructions).toBe(1);
    expect(sharedContext.resume).not.toHaveBeenCalled();

    await emulator.destroy();
    expect(sharedContext.close).not.toHaveBeenCalled();
  });

  it("rejects startup if DOSBox clears the shared SDL audio context", async () => {
    const sharedContext = new FakeAudioContext();
    vi.stubGlobal("AudioContext", class { constructor() { return sharedContext; } });
    const module = {
      ...makeModule(),
      SDL: {
        audioContext: undefined as AudioContext | undefined,
        defaults: {},
      },
    };
    module.callMain.mockImplementation(() => {
      module.SDL.audioContext = undefined;
    });
    vi.stubGlobal("window", { createDosbox: vi.fn(async () => module) });
    const emulator = makeBootEmulator({});

    await expect(emulator.boot()).rejects.toThrow("DOSBox replaced the shared AudioContext");
    expect(sharedContext.close).not.toHaveBeenCalled();
  });

  it("closes a replacement SDL audio context and rejects startup", async () => {
    const sharedContext = new FakeAudioContext();
    const replacementContext = makeLegacyAudioContext();
    vi.stubGlobal("AudioContext", class { constructor() { return sharedContext; } });
    const module = {
      ...makeModule(),
      SDL: {
        audioContext: undefined as AudioContext | ReturnType<typeof makeLegacyAudioContext> | undefined,
        defaults: {},
      },
    };
    module.callMain.mockImplementation(() => {
      module.SDL.audioContext = replacementContext;
    });
    vi.stubGlobal("window", { createDosbox: vi.fn(async () => module) });
    const emulator = makeBootEmulator({});

    await expect(emulator.boot()).rejects.toThrow("DOSBox replaced the shared AudioContext");
    expect(replacementContext.close).toHaveBeenCalledTimes(1);
    expect(sharedContext.close).not.toHaveBeenCalled();
  });

  it("hands a pending explicit unlock to the live replacement emulator", async () => {
    const resume = deferred<void>();
    const exit = deferred<void>();
    const exitStarted = deferred<void>();
    const context = new FakeAudioContext();
    context.onResume = () => resume.promise;
    const legacyResume = vi.fn(async () => undefined);
    const legacyOpen = vi.fn();
    const legacyQueue = vi.fn();
    let moduleNumber = 0;
    vi.stubGlobal("AudioContext", class { constructor() { return context; } });
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      createDosbox: vi.fn(async () => {
        const module = makeModule();
        if (moduleNumber++ === 0) {
          return {
            ...module,
            SDL: {
              audio: { queueNewAudioData: legacyQueue },
              audioContext: { state: "suspended", resume: legacyResume },
              openAudioContext: legacyOpen,
            },
          };
        }
        return module;
      }),
      removeEventListener: vi.fn(),
    });

    const readyA = deferred<CommandInterface>();
    const emulatorA = new DosEmulatorClass({
      bundle: zipSync({}),
      canvas: makeCanvas(),
      config: "",
      onReady: readyA.resolve,
    });
    const commandA = await readyA.promise;
    commandA.exit = async () => {
      exitStarted.resolve();
      return exit.promise;
    };

    const unlock = emulatorA.unlockAudio();
    await vi.waitFor(() => expect(context.resume).toHaveBeenCalledTimes(1));
    const destroyA = emulatorA.destroy();
    await exitStarted.promise;

    const audioStateB = vi.fn();
    const readyB = deferred<CommandInterface>();
    const emulatorB = new DosEmulatorClass({
      bundle: zipSync({}),
      canvas: makeCanvas(),
      config: "",
      onAudioState: audioStateB,
      onReady: readyB.resolve,
    });
    await readyB.promise;

    resume.resolve();
    await expect(unlock).resolves.toBe(false);
    await vi.waitFor(() => expect(audioStateB).toHaveBeenCalledWith(true));

    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(FakeAudioWorkletNode.instances).toHaveLength(1);
    expect(legacyOpen).not.toHaveBeenCalled();
    expect(legacyResume).not.toHaveBeenCalled();
    expect(legacyQueue).not.toHaveBeenCalled();

    exit.resolve();
    await destroyA;
    await emulatorB.destroy();
  });

  it("tears down the current node and reports a processor failure", async () => {
    const context = new FakeAudioContext();
    vi.stubGlobal("AudioContext", class { constructor() { return context; } });
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    await audioSession.unlock();
    const onAudioError = vi.fn();
    const onAudioState = vi.fn();
    const emulator = makeEmulator(onAudioState, onAudioError);

    await expect(emulator.setupAudio(44100)).resolves.toBe(true);
    const node = FakeAudioWorkletNode.instances[0];
    node.dispatchEvent(new Event("processorerror"));

    expect(emulator.audioNode).toBeNull();
    expect(node.port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    expect(node.disconnect).toHaveBeenCalledTimes(1);
    expect(onAudioState).toHaveBeenLastCalledWith(false);
    expect(onAudioError).toHaveBeenCalledWith("오디오 출력 오류");
  });

  it("ignores a processor error delivered after node teardown", async () => {
    const context = new FakeAudioContext();
    vi.stubGlobal("AudioContext", class { constructor() { return context; } });
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    vi.stubGlobal("window", { removeEventListener: vi.fn() });
    await audioSession.unlock();
    const onAudioError = vi.fn();
    const onAudioState = vi.fn();
    const emulator = makeEmulator(onAudioState, onAudioError) as EmulatorInternals & {
      canvas: HTMLCanvasElement;
      ci: CommandInterface | null;
      clickReleaseTimers: Set<ReturnType<typeof setTimeout>>;
      longPressTimer: ReturnType<typeof setTimeout> | null;
      module: unknown;
      onContextMenu: (event: Event) => void;
      onKeyCapture: (event: Event) => void;
      onPointerDown: (event: Event) => void;
      onPointerMove: (event: Event) => void;
      onPointerUp: (event: Event) => void;
      onTouchEnd: (event: Event) => void;
      onTouchMove: (event: Event) => void;
      onTouchStart: (event: Event) => void;
      destroy: () => Promise<void>;
    };
    Object.assign(emulator, {
      canvas: makeCanvas(),
      ci: null,
      clickReleaseTimers: new Set(),
      longPressTimer: null,
      module: null,
      onContextMenu: vi.fn(),
      onKeyCapture: vi.fn(),
      onPointerDown: vi.fn(),
      onPointerMove: vi.fn(),
      onPointerUp: vi.fn(),
      onTouchEnd: vi.fn(),
      onTouchMove: vi.fn(),
      onTouchStart: vi.fn(),
    });

    await emulator.setupAudio(44100);
    const node = FakeAudioWorkletNode.instances[0];
    await emulator.destroy();
    node.dispatchEvent(new Event("processorerror"));

    expect(node.port.postMessage).toHaveBeenCalledTimes(1);
    expect(node.disconnect).toHaveBeenCalledTimes(1);
    expect(onAudioState).toHaveBeenCalledTimes(2);
    expect(onAudioError).not.toHaveBeenCalled();
  });

  it("disconnects custom output and rebinds recreated runtimes to the shared context", async () => {
    const sharedContext = new FakeAudioContext();
    const legacyContexts = [makeLegacyAudioContext(), makeLegacyAudioContext()];
    const modules = legacyContexts.map((legacyContext) => ({
      ...makeModule(),
      SDL: {
        audio: { queueNewAudioData: vi.fn() },
        audioContext: legacyContext,
        openAudioContext: vi.fn(),
      },
    }));
    modules.push({
      ...makeModule(),
      SDL: {
        audio: { queueNewAudioData: vi.fn() },
        audioContext: sharedContext,
        openAudioContext: vi.fn(),
      },
    });
    let moduleIndex = 0;
    vi.stubGlobal("AudioContext", class { constructor() { return sharedContext; } });
    vi.stubGlobal("AudioWorkletNode", FakeAudioWorkletNode);
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      createDosbox: vi.fn(async () => modules[moduleIndex++]),
      removeEventListener: vi.fn(),
    });

    const readyA = deferred<CommandInterface>();
    const emulatorA = new DosEmulatorClass({
      bundle: zipSync({}),
      canvas: makeCanvas(),
      config: "",
      onReady: readyA.resolve,
    });
    const commandA = await readyA.promise;
    await expect(emulatorA.unlockAudio()).resolves.toBe(true);
    const nodeA = FakeAudioWorkletNode.instances[0];
    const exitA = deferred<void>();
    const exitAStarted = deferred<void>();
    commandA.exit = async () => {
      exitAStarted.resolve();
      return exitA.promise;
    };

    const destroyA = emulatorA.destroy();
    await exitAStarted.promise;

    expect(nodeA.port.postMessage).toHaveBeenCalledWith({ type: "reset" });
    expect(nodeA.disconnect).toHaveBeenCalledTimes(1);

    const readyB = deferred<CommandInterface>();
    const emulatorB = new DosEmulatorClass({
      bundle: zipSync({}),
      canvas: makeCanvas(),
      config: "",
      onReady: readyB.resolve,
    });
    await readyB.promise;
    await vi.waitFor(() => expect(FakeAudioWorkletNode.instances).toHaveLength(2));

    exitA.resolve();
    await destroyA;
    expect(legacyContexts[0].close).toHaveBeenCalledTimes(1);
    expect(modules[0].SDL.audioContext).toBe(sharedContext);
    expect(legacyContexts[1].close).toHaveBeenCalledTimes(1);
    expect(modules[1].SDL.audioContext).toBe(sharedContext);

    await emulatorB.destroy();

    expect(legacyContexts[1].close).toHaveBeenCalledTimes(1);
    expect(modules[1].SDL.audioContext).toBe(sharedContext);

    const readyC = deferred<CommandInterface>();
    const emulatorC = new DosEmulatorClass({
      bundle: zipSync({}),
      canvas: makeCanvas(),
      config: "",
      onReady: readyC.resolve,
    });
    await readyC.promise;
    await emulatorC.destroy();

    expect(modules[2].SDL.audioContext).toBe(sharedContext);
    expect(sharedContext.close).not.toHaveBeenCalled();
  });

  it("leaves audio-unlock touches cancelable while preserving canvas touch input", () => {
    const sendMouseMotion = vi.fn();
    const sendMouseSync = vi.fn();
    const focusCanvas = vi.fn();
    const canvas = makeCanvas();
    const emulator = Object.assign(
      Object.create(DosEmulatorClass.prototype),
      {
        canvas,
        ci: {
          sendMouseMotion,
          sendMouseSync,
        },
        focusCanvas,
        leftTouchDown: false,
        longPressStart: { x: 0.5, y: 0.5 },
        longPressTimer: null,
        rightTouchActive: false,
        suppressMouseUntil: 0,
        touchMoved: false,
        touchStartedOnCanvas: false,
      },
    ) as {
      handleTouchEvent: (event: TouchEvent, kind: "down" | "move" | "up") => void;
      longPressTimer: ReturnType<typeof setTimeout> | null;
      touchStartedOnCanvas: boolean;
    };
    const unlock = vi.fn();
    const dialogControl = { closest: vi.fn(() => null) } as unknown as EventTarget;
    const dialogTouch = makeTouchEvent(dialogControl);

    emulator.handleTouchEvent(dialogTouch, "down");

    expect(dialogTouch.defaultPrevented).toBe(false);
    expect(focusCanvas).not.toHaveBeenCalled();
    expect(sendMouseMotion).not.toHaveBeenCalled();
    expect(sendMouseSync).not.toHaveBeenCalled();
    expect(emulator.touchStartedOnCanvas).toBe(false);

    const audioOverlay = {
      closest: vi.fn((selector: string) => (
        selector === "[data-dos-audio-unlock]" ? {} : null
      )),
    } as unknown as EventTarget;
    const overlayTouch = makeTouchEvent(audioOverlay);

    emulator.handleTouchEvent(overlayTouch, "down");
    if (!overlayTouch.defaultPrevented) unlock();

    expect(overlayTouch.defaultPrevented).toBe(false);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(focusCanvas).not.toHaveBeenCalled();
    expect(sendMouseMotion).not.toHaveBeenCalled();

    const canvasTouch = makeTouchEvent(canvas);
    emulator.handleTouchEvent(canvasTouch, "down");

    expect(canvasTouch.defaultPrevented).toBe(true);
    expect(focusCanvas).toHaveBeenCalledTimes(1);
    expect(sendMouseMotion).toHaveBeenCalledTimes(1);
    expect(sendMouseSync).toHaveBeenCalledTimes(1);
    if (emulator.longPressTimer) clearTimeout(emulator.longPressTimer);
  });

  it("forwards aborts only while the emulator is active", async () => {
    const module = {
      FS: { writeFile: vi.fn() },
      callMain: vi.fn(),
    };
    const onError = vi.fn();
    let onAbort: ((reason: unknown) => void) | undefined;
    const emulator = makeBootEmulator({
      opts: {
        bundle: new Uint8Array(),
        canvas: {} as HTMLCanvasElement,
        config: "",
        onError,
      },
    });
    vi.stubGlobal("window", {
      createDosbox: vi.fn(async (options: { onAbort?: (reason: unknown) => void }) => {
        onAbort = options.onAbort;
        return module;
      }),
    });

    await emulator.boot();
    onAbort?.("active abort");
    emulator.exiting = true;
    onAbort?.("late abort");

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("active abort");
  });
});
