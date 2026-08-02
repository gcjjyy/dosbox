import { useSyncExternalStore } from "react";
import { audioSession, type AudioSessionState } from "./audio-session";

const SERVER_SNAPSHOT: AudioSessionState = "locked";

export function useAudioSessionState(): AudioSessionState {
  return useSyncExternalStore(
    audioSession.subscribe,
    audioSession.getSnapshot,
    () => SERVER_SNAPSHOT,
  );
}
