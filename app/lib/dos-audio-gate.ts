import { type AudioSession } from "./audio-session";

export class DosAudioGate {
  constructor(
    private readonly session: AudioSession,
    private readonly prepareOutput: () => Promise<boolean>,
    private readonly resumeLegacyOutput?: () => void,
  ) {}

  async unlock(): Promise<boolean> {
    if (this.session.getSnapshot() !== "running" && !await this.session.unlock()) return false;
    this.resumeLegacyOutput?.();
    return this.prepareOutput();
  }

  attachIfUnlocked(): Promise<boolean> {
    if (this.session.getSnapshot() !== "running") return Promise.resolve(false);
    return this.prepareOutput();
  }
}
