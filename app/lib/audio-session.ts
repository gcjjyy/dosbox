export type AudioSessionState =
  | "locked"
  | "running"
  | "suspended"
  | "interrupted"
  | "closed"
  | "unavailable";

function createAudioContext(): AudioContext {
  if (typeof AudioContext === "undefined") {
    throw new Error("AudioContext unavailable");
  }

  return new AudioContext();
}

export class AudioSession {
  private context: AudioContext | null = null;
  private snapshot: AudioSessionState = "locked";
  private listeners = new Set<() => void>();
  private unlocked = false;
  private unlockInProgress = false;
  private unlockPromise: Promise<boolean> | null = null;
  private suspendPromise: Promise<void> | null = null;

  constructor(private readonly createContext: () => AudioContext = createAudioContext) {}

  getContext(): AudioContext {
    if (!this.context) {
      try {
        this.context = this.createContext();
        this.context.addEventListener("statechange", this.handleStateChange);
      } catch (error) {
        this.setSnapshot("unavailable");
        throw error;
      }
    }

    this.updateSnapshot();
    return this.context;
  }

  unlock(): Promise<boolean> {
    if (this.unlockPromise) return this.unlockPromise;

    this.unlockInProgress = true;
    this.unlockPromise = this.resumeContext();
    return this.unlockPromise;
  }

  getSnapshot = (): AudioSessionState => this.snapshot;

  ownsContext(context: AudioContext | null | undefined): boolean {
    return context != null && context === this.context;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private async resumeContext(): Promise<boolean> {
    try {
      const context = this.getContext();
      const pendingSuspend = this.suspendPromise;
      if (pendingSuspend) await pendingSuspend;

      await context.resume();

      if (context.state !== "running") {
        this.updateSnapshot();
        return false;
      }

      this.unlocked = true;
      this.updateSnapshot();
      return true;
    } catch {
      this.updateSnapshot();
      return false;
    } finally {
      this.unlockInProgress = false;
      this.updateSnapshot();
      this.unlockPromise = null;
    }
  }

  private handleStateChange = (): void => {
    this.updateSnapshot(true);
  };

  private updateSnapshot(notifyOnSameState = false): void {
    const context = this.context;
    if (!context) return;

    if (!this.unlocked && context.state === "running") {
      this.suspendUnexpectedRunningContext();
      this.setSnapshot("locked", notifyOnSameState);
      return;
    }

    if (!this.unlocked && context.state === "suspended") {
      this.setSnapshot("locked", notifyOnSameState);
      return;
    }

    this.setSnapshot(context.state, notifyOnSameState);
  }

  private suspendUnexpectedRunningContext(): void {
    const context = this.context;
    if (!context || this.unlockInProgress || this.suspendPromise) return;

    this.suspendPromise = Promise.resolve(context.suspend())
      .catch(() => undefined)
      .then(() => undefined)
      .finally(() => {
        this.suspendPromise = null;
      });
  }

  private setSnapshot(next: AudioSessionState, notifyOnSameState = false): void {
    if (this.snapshot !== next) {
      this.snapshot = next;
      this.notify();
      return;
    }

    if (notifyOnSameState) this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

export const audioSession = new AudioSession();

export function audioPromptRequired(
  engineReady: boolean,
  outputReady: boolean,
  state: AudioSessionState,
): boolean {
  return engineReady && (!outputReady || state !== "running");
}
