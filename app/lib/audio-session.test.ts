import { describe, expect, it, vi } from "vitest";
import { AudioSession, audioPromptRequired } from "./audio-session";

class FakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  resumeError: Error | null = null;
  resumeAfterStateChangeError: Error | null = null;
  suspendPromise: Promise<void> | null = null;
  resume = vi.fn(async () => {
    if (this.resumeError) throw this.resumeError;
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
    if (this.resumeAfterStateChangeError) throw this.resumeAfterStateChangeError;
  });
  suspend = vi.fn(() => {
    if (this.suspendPromise) {
      return this.suspendPromise.then(() => {
        this.state = "suspended";
        this.dispatchEvent(new Event("statechange"));
      });
    }
    this.state = "suspended";
    this.dispatchEvent(new Event("statechange"));
    return Promise.resolve();
  });
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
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

  it("waits for a pre-unlock suspension before resuming the context", async () => {
    const { context, session } = makeSession();
    const pendingSuspend = deferred();
    context.suspendPromise = pendingSuspend.promise;
    context.state = "running";
    session.getContext();

    const unlock = session.unlock();
    await Promise.resolve();
    expect(context.resume).not.toHaveBeenCalled();

    pendingSuspend.resolve();
    await expect(unlock).resolves.toBe(true);
    expect(context.state).toBe("running");
    expect(session.getSnapshot()).toBe("running");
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

  it("relocks a context that starts while its initial resume rejects", async () => {
    const { context, session } = makeSession();
    context.resumeAfterStateChangeError = new Error("blocked after running");

    await expect(session.unlock()).resolves.toBe(false);
    await Promise.resolve();

    expect(context.state).toBe("suspended");
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toBe("locked");
  });

  it("keeps a previously unlocked context running when a later resume rejects", async () => {
    const { context, session } = makeSession();
    await expect(session.unlock()).resolves.toBe(true);
    context.state = "suspended";
    context.dispatchEvent(new Event("statechange"));
    context.resumeAfterStateChangeError = new Error("later resume failed");

    await expect(session.unlock()).resolves.toBe(false);

    expect(context.state).toBe("running");
    expect(context.suspend).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toBe("running");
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
