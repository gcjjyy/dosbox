import type { DosEmulator } from "./dos-emulator";

type FocusableDosInput = Pick<DosEmulator, "focusInput">;

export function restoreDosFocusAfterOptionsChange(
  previousOpen: boolean,
  currentOpen: boolean,
  emulator: FocusableDosInput | null,
): boolean {
  if (previousOpen && !currentOpen) emulator?.focusInput();
  return currentOpen;
}
