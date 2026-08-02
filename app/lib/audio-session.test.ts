import { describe, expect, it, vi } from "vitest";
import { AudioSession, audioPromptRequired } from "./audio-session";

class FakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  resumeError: Error | null = null;
  resume = vi.fn(async () => {
    if (this.resumeError) throw this.resumeError;
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
    this.dispatchEvent(new Event("statechange"));
  });
}

function makeSession() {
  const context = new FakeAudioContext();
  return {
    context,
    session: new AudioSession(() => context as unknown as AudioContext),
  };
}

describe("AudioSession", () => {
  it("does not resume when the emulator only acquires its context", () => {
    const { context, session } = makeSession();
    expect(session.getContext()).toBe(context);
    expect(context.resume).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toBe("locked");
  });

  it("suspends a context that auto-runs before explicit unlock", async () => {
    const { context, session } = makeSession();
    context.state = "running";
    session.getContext();
    await Promise.resolve();
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toBe("locked");
  });

  it("becomes running only after a successful explicit unlock", async () => {
    const { context, session } = makeSession();
    await expect(session.unlock()).resolves.toBe(true);
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toBe("running");
  });

  it("keeps the prompt after a failed unlock or incomplete output", async () => {
    const { context, session } = makeSession();
    context.resumeError = new Error("blocked");
    await expect(session.unlock()).resolves.toBe(false);
    expect(audioPromptRequired(true, false, session.getSnapshot())).toBe(true);
    expect(audioPromptRequired(true, false, "running")).toBe(true);
  });

  it("hides the prompt only for a running context with ready output", () => {
    expect(audioPromptRequired(false, false, "locked")).toBe(false);
    expect(audioPromptRequired(true, true, "running")).toBe(false);
    expect(audioPromptRequired(true, true, "suspended")).toBe(true);
  });

  it("reuses the same context after the first consumer releases its nodes", async () => {
    const { context, session } = makeSession();
    await session.unlock();
    expect(session.getContext()).toBe(context);
    expect(session.getContext()).toBe(context);
  });
});
