import { describe, expect, it } from "vitest";
import { browserCode, virtualCode } from "./dos-input";
import { SC } from "./dos-keymap";
describe("DOSBox-R key positions", () => {
  it("maps virtual keys to physical DOM code strings", () => {
    expect([SC.A, SC.F12, SC.LEFT, SC.ENTER, SC.MINUS, SC.CTRL].map(virtualCode))
      .toEqual(["KeyA", "F12", "ArrowLeft", "Enter", "Minus", "ControlLeft"]);
  });
  it("recovers mobile IME events when the physical key is unavailable", () => {
    expect(browserCode({code:"",key:"a"})).toBe("KeyA");
    expect(browserCode({code:"Unidentified",key:"+"})).toBe("Equal");
    expect(browserCode({code:"",key:"ㅁ"})).toBeUndefined();
    expect(browserCode({code:"KeyA",key:"ㅁ"})).toBe("KeyA");
  });
});
