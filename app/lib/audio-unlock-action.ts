export interface AudioUnlockEmulator {
  unlockAudio: () => Promise<boolean>;
}

interface AudioUnlockAttemptOptions {
  emulator: AudioUnlockEmulator;
  generation: number;
  isCurrent: (emulator: AudioUnlockEmulator, generation: number) => boolean;
  setUnlocking: (unlocking: boolean) => void;
  setStatus: (status: string | null) => void;
}

export async function runAudioUnlockAttempt({
  emulator,
  generation,
  isCurrent,
  setUnlocking,
  setStatus,
}: AudioUnlockAttemptOptions): Promise<void> {
  setUnlocking(true);
  setStatus(null);

  try {
    const ready = await emulator.unlockAudio();
    if (isCurrent(emulator, generation) && !ready) {
      setStatus("오디오 출력 준비 실패");
    }
  } catch {
    if (isCurrent(emulator, generation)) {
      setStatus("오디오 출력 준비 실패");
    }
  } finally {
    if (isCurrent(emulator, generation)) {
      setUnlocking(false);
    }
  }
}
