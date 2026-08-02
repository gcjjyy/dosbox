import { describe, expect, it, vi } from "vitest";
import { restoreDosFocusAfterOptionsChange } from "./options-dialog-focus";

describe("restoreDosFocusAfterOptionsChange", () => {
  it("focuses DOS only on an open-to-closed transition", () => {
    const emulator = { focusInput: vi.fn() };

    expect(restoreDosFocusAfterOptionsChange(false, false, emulator)).toBe(false);
    expect(restoreDosFocusAfterOptionsChange(false, true, emulator)).toBe(true);
    expect(restoreDosFocusAfterOptionsChange(true, true, emulator)).toBe(true);
    expect(emulator.focusInput).not.toHaveBeenCalled();

    expect(restoreDosFocusAfterOptionsChange(true, false, emulator)).toBe(false);
    expect(emulator.focusInput).toHaveBeenCalledTimes(1);
  });

  it("accepts a missing emulator while the route is booting", () => {
    expect(restoreDosFocusAfterOptionsChange(true, false, null)).toBe(false);
  });
});
