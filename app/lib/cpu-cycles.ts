export const DEFAULT_CYCLES = 10000;
export const CYCLES_STEP = 1000;
export const CYCLES_MIN = 3000;
export const CYCLES_MAX = 100000;

export function clampCycles(n: number): number {
  if (Number.isNaN(n)) return DEFAULT_CYCLES;
  return Math.max(CYCLES_MIN, Math.min(CYCLES_MAX, Math.round(n)));
}
