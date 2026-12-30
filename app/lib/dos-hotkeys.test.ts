import { describe, expect, it, vi } from "vitest";
import { createDosHotkeys } from "./dos-hotkeys";

function setup() {
  const actions = {
    tap: vi.fn(), fullscreen: vi.fn(), settings: vi.fn(), media: vi.fn(),
    screenshot: vi.fn(), cycles: vi.fn(), ctrlAltDel: vi.fn(),
  };
  const { handle, reset } = createDosHotkeys(actions);
  function send(type: string, code: string, extra?: KeyboardEventInit) {
    return handle({ type, code, key: code, ...extra } as KeyboardEvent);
  }
  const down = (code: string, extra?: KeyboardEventInit) => send("keydown", code, extra);
  const up = (code: string, extra?: KeyboardEventInit) => send("keyup", code, extra);
  return { actions, reset, down, up };
}

describe("DOSBox-X host keys", () => {
  it.each(["F11", "F12"])("passes a single %s tap to DOS only on release", host => {
    const { actions, down, up } = setup();
    expect(down(host)).toBe(true);
    expect(down(host, { repeat: true })).toBe(true);
    expect(actions.tap).not.toHaveBeenCalled();
    expect(up(host)).toBe(true);
    expect(up(host)).toBe(false);
    expect(actions.tap.mock.calls).toEqual([[host]]);
  });

  it.each([
    ["KeyF", "fullscreen"], ["KeyC", "settings"], ["KeyP", "screenshot"],
    ["KeyO", "media"], ["KeyD", "media"], ["Delete", "ctrlAltDel"],
  ] as const)("runs %s once even if the host is released first", (code, action) => {
    const { actions, down, up } = setup();
    expect(down(code)).toBe(false);
    expect(up(code)).toBe(false);
    expect(down("F11")).toBe(true);
    expect(down(code)).toBe(true);
    expect(down(code, { repeat: true })).toBe(true);
    expect(up("F11")).toBe(true);
    expect(down(code, { repeat: true })).toBe(true);
    expect(up(code)).toBe(true);
    expect(actions[action]).toHaveBeenCalledTimes(1);
    expect(actions.tap).not.toHaveBeenCalled();
  });

  it("allows several cycle adjustments during one host press and keeps keypad keys in DOS", () => {
    const { actions, down, up } = setup();
    down("F12");
    for (const code of ["Equal", "Minus", "ArrowLeft"]) {
      expect(down(code)).toBe(true);
      expect(up(code)).toBe(true);
    }
    expect(down("NumpadAdd")).toBe(false);
    expect(up("NumpadAdd")).toBe(false);
    expect(up("F12")).toBe(true);
    expect(actions.cycles.mock.calls).toEqual([[1], [-1], [0]]);
    expect(actions.tap).not.toHaveBeenCalled();
  });

  it.each(["ctrlKey", "altKey", "metaKey", "shiftKey", "isComposing"])(
    "leaves modified guest input alone with %s", flag => {
      const { actions, down, up } = setup();
      const modifier = { [flag]: true };
      expect(down("F11", modifier)).toBe(false);
      expect(down("KeyF")).toBe(false);
      expect(up("KeyF")).toBe(false);
      expect(up("F11")).toBe(false);
      expect(down("F12")).toBe(true);
      expect(down("KeyF", modifier)).toBe(false);
      expect(up("KeyF")).toBe(false);
      expect(up("F12", modifier)).toBe(true);
      expect(actions.fullscreen).not.toHaveBeenCalled();
      expect(actions.tap).not.toHaveBeenCalled();
    },
  );

  it("does not intercept the release of a previously held guest key", () => {
    const { actions, down, up } = setup();
    expect(down("KeyP")).toBe(false);
    down("F12");
    expect(down("KeyP", { repeat: true })).toBe(false);
    expect(up("KeyP")).toBe(false);
    expect(up("F12")).toBe(true);
    expect(actions.screenshot).not.toHaveBeenCalled();
    expect(actions.tap).toHaveBeenCalledWith("F12");
  });

  it("uses physical keys under other layouts and handles overlapping host presses", () => {
    const { actions, down, up } = setup();
    down("F11");
    down("F12");
    expect(down("KeyF", { key: "ㄹ" })).toBe(true);
    expect(up("KeyF")).toBe(true);
    up("F12");
    up("F11");
    expect(actions.fullscreen).toHaveBeenCalledOnce();
    expect(actions.tap).not.toHaveBeenCalled();
  });

  it("drops pending taps and captured commands when focus leaves the canvas", () => {
    const { actions, down, up, reset } = setup();
    down("F12");
    reset();
    down("F12", { repeat: true });
    expect(down("KeyC")).toBe(false);
    expect(up("KeyC")).toBe(false);
    up("F12");
    expect(actions.tap).not.toHaveBeenCalled();
    expect(actions.settings).not.toHaveBeenCalled();

    actions.settings.mockImplementation(reset); // a dialog can take focus immediately
    down("F11");
    expect(down("KeyC")).toBe(true);
    expect(down("KeyC")).toBe(false);
    expect(up("KeyC")).toBe(false);
    up("F11");
    expect(actions.settings).toHaveBeenCalledOnce();
    expect(actions.tap).not.toHaveBeenCalled();
  });
});
