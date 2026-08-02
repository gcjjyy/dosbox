import { describe, expect, it, vi } from "vitest";
import { runAudioUnlockAttempt } from "./audio-unlock-action";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("runAudioUnlockAttempt", () => {
  it("does not let an old emulator result or finally block mutate its replacement", async () => {
    const pending = deferred<boolean>();
    const oldEmulator = { unlockAudio: vi.fn(() => pending.promise) };
    const replacement = { unlockAudio: vi.fn(async () => true) };
    let current = { emulator: oldEmulator, generation: 1 };
    let unlocking = false;
    let status: string | null = "stale";

    const attempt = runAudioUnlockAttempt({
      emulator: oldEmulator,
      generation: 1,
      isCurrent: (emulator, generation) => (
        current.emulator === emulator && current.generation === generation
      ),
      setUnlocking: (value) => { unlocking = value; },
      setStatus: (value) => { status = value; },
    });

    expect(unlocking).toBe(true);
    expect(status).toBeNull();

    current = { emulator: replacement, generation: 2 };
    unlocking = false;
    status = "replacement status";
    pending.resolve(false);
    await attempt;

    expect(unlocking).toBe(false);
    expect(status).toBe("replacement status");
    expect(replacement.unlockAudio).not.toHaveBeenCalled();
  });

  it("reports a concise retry status for the current emulator", async () => {
    const emulator = { unlockAudio: vi.fn(async () => false) };
    let unlocking = false;
    let status: string | null = null;

    await runAudioUnlockAttempt({
      emulator,
      generation: 4,
      isCurrent: (candidate, generation) => candidate === emulator && generation === 4,
      setUnlocking: (value) => { unlocking = value; },
      setStatus: (value) => { status = value; },
    });

    expect(unlocking).toBe(false);
    expect(status).toBe("오디오 출력 준비 실패");
  });
});
