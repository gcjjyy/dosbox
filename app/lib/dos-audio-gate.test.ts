import { describe, expect, it, vi } from "vitest";
import { AudioSession } from "./audio-session";
import { DosAudioGate } from "./dos-audio-gate";

class GateFakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  onResume: (() => void) | null = null;
  resume = vi.fn(async () => {
    this.onResume?.();
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
}

function makeSession() {
  const context = new GateFakeAudioContext();
  const session = new AudioSession(() => context as unknown as AudioContext);
  return { context, session };
}

describe("DosAudioGate", () => {
  it("does not prepare output before the explicit button unlock", async () => {
    const { session } = makeSession();
    const prepareOutput = vi.fn(async () => true);
    const gate = new DosAudioGate(session, prepareOutput);
    await expect(gate.attachIfUnlocked()).resolves.toBe(false);
    expect(prepareOutput).not.toHaveBeenCalled();
  });

  it("unlocks first and then prepares output", async () => {
    const { context, session } = makeSession();
    const order: string[] = [];
    context.onResume = () => order.push("resume");
    const gate = new DosAudioGate(session, async () => {
      order.push("prepare");
      return true;
    });
    await expect(gate.unlock()).resolves.toBe(true);
    expect(order).toEqual(["resume", "prepare"]);
  });

  it("attaches a later output without a second resume", async () => {
    const { context, session } = makeSession();
    const first = new DosAudioGate(session, async () => true);
    await first.unlock();
    const prepareLater = vi.fn(async () => true);
    const resumeLegacyLater = vi.fn();
    const later = new DosAudioGate(session, prepareLater, resumeLegacyLater);
    await expect(later.attachIfUnlocked()).resolves.toBe(true);
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(prepareLater).toHaveBeenCalledTimes(1);
    expect(resumeLegacyLater).not.toHaveBeenCalled();
  });
});
