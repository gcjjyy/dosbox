import { describe, it, expect } from "vitest";
import {
  DEFAULT_CYCLES,
  CYCLES_STEP,
  CYCLES_MIN,
  CYCLES_MAX,
  clampCycles,
} from "./cpu-cycles";

describe("cpu-cycles", () => {
  it("exposes 10000 default and absolute step", () => {
    expect(DEFAULT_CYCLES).toBe(10000);
    expect(CYCLES_STEP).toBe(1000);
    expect(CYCLES_MIN).toBe(3000);
    expect(CYCLES_MAX).toBe(100000);
  });

  it("clamps within [MIN, MAX]", () => {
    expect(clampCycles(50)).toBe(CYCLES_MIN);
    expect(clampCycles(999999)).toBe(CYCLES_MAX);
    expect(clampCycles(8000)).toBe(8000);
  });

  it("rounds and falls back to default on NaN", () => {
    expect(clampCycles(8000.7)).toBe(8001);
    expect(clampCycles(Number.NaN)).toBe(DEFAULT_CYCLES);
  });
});
