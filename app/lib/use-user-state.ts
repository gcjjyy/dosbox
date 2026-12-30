import { useCallback, useEffect, useRef, useState } from "react";
import { hasUserState } from "./user-state";

export function useUserState(): [boolean, () => void] {
  const [hasSave, setHasSave] = useState(false);
  const revision = useRef(0);

  const refresh = useCallback(() => {
    const current = ++revision.current;
    void hasUserState().then((present) => {
      if (current === revision.current) setHasSave(present);
    }).catch((error) => console.warn("[dosbox] could not check local save", error));
  }, []);

  useEffect(() => {
    refresh();
    return () => { revision.current++; };
  }, [refresh]);

  return [hasSave, refresh];
}
