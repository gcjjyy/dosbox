export const AUDIO_UNLOCK_TARGET_ATTRIBUTE = "data-dos-audio-unlock";

export const AUDIO_UNLOCK_TARGET_PROPS = {
  [AUDIO_UNLOCK_TARGET_ATTRIBUTE]: "",
} as const;

interface ElementLikeTarget {
  closest?: (selector: string) => unknown;
  parentElement?: ElementLikeTarget | null;
}

export function isAudioUnlockTouchTarget(target: EventTarget | null): boolean {
  const candidate = target as ElementLikeTarget | null;
  const element = typeof candidate?.closest === "function"
    ? candidate
    : candidate?.parentElement;
  return typeof element?.closest === "function"
    && element.closest(`[${AUDIO_UNLOCK_TARGET_ATTRIBUTE}]`) !== null;
}
