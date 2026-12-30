import { useEffect, useState, type RefObject } from "react";
import { accountChannel } from "./account-client";

type AccountState = "current" | "newer" | "signed-out";

// A newer save calls for a warning. A different login must no longer
// expose the old user's machine, dialogs or private downloads.
export function useAccountRevision(
  view: string | null,
  revision: RefObject<string | null>,
  saveQueue: RefObject<Promise<void>>,
  resetting: RefObject<boolean>,
): AccountState {
  const [state, setState] = useState<AccountState>("current");

  useEffect(() => {
    setState("current");
    if (!view) return;
    let pending: AbortController | undefined;

    async function check(sessionChange = false) {
      if (!sessionChange && (pending || document.hidden)) return;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      const queue = saveQueue.current;
      try {
        // Wait for any pending ETag update on focus. An explicit session
        // change needs immediate handling even on a hidden or busy tab.
        if (!sessionChange) await queue;
        if (controller.signal.aborted) return;
        const before = revision.current;
        const response = await fetch("/api/account", {
          credentials: "same-origin", cache: "no-store", mode: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok || controller.signal.aborted) return;
        const active = response.headers.get("X-Dosbox-View");
        if (active !== view) {
          // A proxy or an older server may omit the header. Only an
          // explicit anonymous response establishes a logout in that case.
          if (!active && (await response.json())?.user !== null) return;
          if (!controller.signal.aborted) setState("signed-out");
          return;
        }
        // A reset can fail after a sibling signs out. Only suppress
        // version notices during reset, never the session check above.
        if (resetting.current) return;
        const tag = response.headers.get("X-Dosbox-Revision");
        if (tag && before && before === revision.current && queue === saveQueue.current) {
          setState(tag === before ? "current" : "newer");
        }
      } catch {
        // A failed request is not proof of logout. If-Match still protects writes.
      } finally {
        if (pending === controller) pending = undefined;
      }
    }

    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(accountChannel);
      channel.onmessage = () => void check(true);
    } catch { /* Fall back to focus and visibility below. */ }
    const onFocus = () => { void check(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      pending?.abort();
      channel?.close();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [view, revision, saveQueue, resetting]);

  return state;
}
