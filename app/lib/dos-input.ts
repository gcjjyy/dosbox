import { keymap, SHIFT_LABELS } from "./dos-keymap";

const domCodes = new Map(Object.entries(keymap).map(([name, n]) => [n, name]));
export function virtualCode(key: number): string | undefined {
  return domCodes.get(key);
}

// Some Android keyboards report no physical key position.
export function browserCode(event: Pick<KeyboardEvent, "code" | "key">): string | undefined {
  if (event.code && event.code !== "Unidentified") return event.code;
  if (event.key.length !== 1 || !/^[ -~]$/.test(event.key)) return undefined;
  const shifted = Object.entries(SHIFT_LABELS).find(([, value]) => value === event.key);
  return virtualCode(shifted ? Number(shifted[0]) : event.key.toUpperCase().charCodeAt(0));
}
