import { browserCode } from "./dos-input";

type HostKey = "F11" | "F12";
export interface DosHotkeyActions {
  tap(code: HostKey): void;
  fullscreen(): void;
  settings(): void;
  screenshot(): void;
  media(): void;
  ctrlAltDel(): void;
  cycles(direction: -1 | 0 | 1): void;
}

// The canvas owns event cancellation. A true result means it must skip
// sending this event to DOS. Call reset on blur before restoring input.
export function createDosHotkeys(actions: DosHotkeyActions) {
  const commands = new Map<string, () => void>([
    ["KeyF", () => actions.fullscreen()],
    ["KeyC", () => actions.settings()],
    ["KeyP", () => actions.screenshot()],
    ["KeyO", () => actions.media()],
    ["KeyD", () => actions.media()],
    ["Equal", () => actions.cycles(1)],
    ["Minus", () => actions.cycles(-1)],
    ["ArrowLeft", () => actions.cycles(0)],
    ["Delete", () => actions.ctrlAltDel()],
  ]);
  // Defer a host key's guest tap until release. Never leave a guest F11 or
  // F12 held while a shortcut opens a dialog and takes focus from DOS.
  const pending = new Map<HostKey, boolean>();
  const captured = new Set<string>();

  function handle(event: KeyboardEvent): boolean {
    if (event.type !== "keydown" && event.type !== "keyup") return false;
    const code = browserCode(event);
    if (!code) return false;
    const up = event.type === "keyup";
    const modified = event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing;
    if (code === "F11" || code === "F12") {
      if (up) {
        const tap = pending.get(code);
        if (!pending.delete(code)) return false; // A modified keydown went to DOS.
        if (tap && !modified) actions.tap(code);
        return true;
      }
      if (pending.has(code)) return true;
      if (modified || event.repeat) return false;
      pending.set(code, true);
      return true;
    }

    // A shortcut's release belongs to us even if its host key came up first.
    if (up) return captured.delete(code);
    if (captured.has(code)) return true;
    if (!pending.size || modified || event.repeat) return false;
    const command = commands.get(code);
    if (!command) return false;
    for (const host of pending.keys()) pending.set(host, false);
    captured.add(code);
    command();
    return true;
  }

  function reset() {
    pending.clear();
    captured.clear();
  }

  return { handle, reset };
}
