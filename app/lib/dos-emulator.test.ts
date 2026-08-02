import { afterEach, describe, expect, it, vi } from "vitest";
import { audioSession } from "./audio-session";
import { DosAudioGate } from "./dos-audio-gate";
import { DosEmulator, type CommandInterface } from "./dos-emulator";
import { SingleFlight } from "./single-flight";

class FakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  sampleRate = 44100;
  destination = {} as AudioDestinationNode;
  addModule = vi.fn<() => Promise<void>>();
  audioWorklet = { addModule: this.addModule };
  resume = vi.fn(async () => {
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
}

class FakeAudioWorkletNode {
  static instances: FakeAudioWorkletNode[] = [];

  port = { postMessage: vi.fn() };
  connect = vi.fn();
  disconnect = vi.fn();

  constructor(..._args: unknown[]) {
    FakeAudioWorkletNode.instances.push(this);
  }
}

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
  opts: { onAudioState?: (ready: boolean) => void };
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
    onReady?: (ci: CommandInterface) => void;
  };
};

function makeEmulator(onAudioState?: (ready: boolean) => void): EmulatorInternals {
  const emulator = Object.create(DosEmulator.prototype) as EmulatorInternals;
  Object.assign(emulator, {
    audioChannels: 1,
    audioCtx: null,
    audioNode: null,
    audioSetupFlight: new SingleFlight<boolean>(),
    audioSourceRate: 44100,
    audioUnlockFlight: new SingleFlight<boolean>(),
    exiting: false,
    focusCanvas: vi.fn(),
    opts: { onAudioState },
    resampleRatio: 1,
    resumeLegacyAudioOutput: vi.fn(),
  });
  emulator.audioGate = new DosAudioGate(
    audioSession,
    () => emulator.setupAudio(emulator.audioSourceRate),
    () => emulator.resumeLegacyAudioOutput(),
  );
  return emulator;
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeAudioWorkletNode.instances = [];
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
    const context = audioSession.getContext() as unknown as FakeAudioContext;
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
    const emulator: BootInternals = {
      audioGate: {
        attachIfUnlocked: () => {
          markAttachmentStarted();
          return attachment;
        },
      },
      attachListeners: vi.fn(),
      boot: (DosEmulator.prototype as unknown as BootInternals).boot,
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
        onReady,
      },
    };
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

  it("forwards aborts only while the emulator is active", async () => {
    const module = {
      FS: { writeFile: vi.fn() },
      callMain: vi.fn(),
    };
    const onError = vi.fn();
    let onAbort: ((reason: unknown) => void) | undefined;
    const emulator: BootInternals = {
      audioGate: { attachIfUnlocked: async () => false },
      attachListeners: vi.fn(),
      boot: (DosEmulator.prototype as unknown as BootInternals).boot,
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
        onError,
      },
    };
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
