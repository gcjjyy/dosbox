# Tablet Options Touch and Cycle Default Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make tablet touches operate the options dialog without reaching DOSBox, restore DOS canvas focus when the dialog closes, and change only the unsaved cycle default to 10,000.

**Architecture:** DOS touch ownership is decided at gesture start from both the event target and canvas bounds, while window capture remains responsible for continuing an accepted gesture. Options focus restoration is modeled by a small pure transition helper and executed from the route in a post-DOM layout effect through a public emulator focus method. Cycle defaults remain centralized, but historical numeric values stop being migrated so every existing saved value is preserved.

**Tech Stack:** React 19, TypeScript 5.9, React Router 7, Vitest 2, DOSBox 0.74-3 WASM, PM2

## Global Constraints

- Only a gesture whose initial target is the actual DOS canvas may create DOS touch input.
- Existing single-touch, two-finger, long-press, move, release, and audio-unlock behavior must remain unchanged.
- Closing the options dialog restores focus only and must not synthesize a DOS click or key event.
- The unsaved default is exactly 10,000 cycles.
- Every valid saved numeric cycle value, including 20,000 and 80,000, remains unchanged.
- No audio, save-data, authentication, or WASM-binary changes.
- Release version is exactly 1.1.46.

---

### Task 1: Restrict DOS touch ownership to the canvas target

**Files:**
- Modify: `app/lib/dos-emulator.test.ts`
- Modify: `app/lib/dos-emulator.ts:838-861`

**Interfaces:**
- Consumes: `DosEmulator.canvas: HTMLCanvasElement`, `TouchEvent.target`, and `isAudioUnlockTouchTarget(target)`.
- Produces: gesture-start behavior where `touchStartedOnCanvas` becomes true only for `event.target === canvas` with in-bounds coordinates.

- [ ] **Step 1: Read the test-quality rules**

Read `superpowers:test-driven-development/writing-good-tests.md` completely before editing the test.

- [ ] **Step 2: Refactor the touch-event test fixture and add the failing regression assertion**

Change `makeTouchEvent` to receive an explicit target:

```ts
function makeTouchEvent(target: EventTarget) {
  const cancelable = true;
  let defaultPrevented = false;
  const event = {
    cancelable,
    changedTouches: [],
    get defaultPrevented() { return defaultPrevented; },
    preventDefault: vi.fn(() => {
      if (cancelable) defaultPrevented = true;
    }),
    target,
    touches: [{ clientX: 120, clientY: 80 }],
  };
  return event as unknown as TouchEvent & { defaultPrevented: boolean };
}
```

In the existing touch lifecycle test, keep one `canvas` instance in the emulator and add a dialog control target whose coordinates still overlap the canvas:

```ts
const canvas = makeCanvas();
const dialogControl = { closest: vi.fn(() => null) } as unknown as EventTarget;
const dialogTouch = makeTouchEvent(dialogControl);

emulator.handleTouchEvent(dialogTouch, "down");

expect(dialogTouch.defaultPrevented).toBe(false);
expect(focusCanvas).not.toHaveBeenCalled();
expect(sendMouseMotion).not.toHaveBeenCalled();
expect(sendMouseSync).not.toHaveBeenCalled();
expect(emulator.touchStartedOnCanvas).toBe(false);
```

Construct the audio overlay target with `closest()` returning an object only for `[data-dos-audio-unlock]`, and construct the accepted canvas event with `makeTouchEvent(canvas)`.

- [ ] **Step 3: Run the focused test and verify RED**

Run:

```bash
npm test -- app/lib/dos-emulator.test.ts
```

Expected: FAIL because the dialog touch is classified by coordinates, calls `preventDefault()`, focuses the canvas, and sends mouse motion.

- [ ] **Step 4: Implement the minimal target gate**

Change the first-touch block in `handleTouchEvent` so a new gesture returns before side effects unless it begins on the exact canvas:

```ts
if (kind === "down" && touches.length >= 1 && !this.touchStartedOnCanvas) {
  if (e.target !== this.canvas) return;
  this.touchStartedOnCanvas = this.isInsideCanvas(touches[0].clientX, touches[0].clientY);
  if (this.touchStartedOnCanvas) this.focusCanvas();
}
```

Keep the audio-unlock early return before this block and do not move or remove the window capture listeners.

- [ ] **Step 5: Run the focused test and verify GREEN**

Run:

```bash
npm test -- app/lib/dos-emulator.test.ts
```

Expected: all `dos-emulator` tests pass; dialog touches remain unprevented and real canvas touches still send DOS input.

- [ ] **Step 6: Commit the touch ownership fix**

```bash
git add app/lib/dos-emulator.test.ts app/lib/dos-emulator.ts
git commit -m "fix(input): isolate canvas touch gestures"
```

### Task 2: Restore DOS focus after the options dialog closes

**Files:**
- Create: `app/lib/options-dialog-focus.ts`
- Create: `app/lib/options-dialog-focus.test.ts`
- Modify: `app/lib/dos-emulator.ts:827-829`
- Modify: `app/lib/dos-emulator.test.ts`
- Modify: `app/routes/_index.tsx:1-60`

**Interfaces:**
- Produces: `DosEmulator.focusInput(): void`.
- Produces: `restoreDosFocusAfterOptionsChange(previousOpen: boolean, currentOpen: boolean, emulator: Pick<DosEmulator, "focusInput"> | null): boolean`.
- Consumes: `emulatorRef.current` and the `showOptions` state transition in the index route.

- [ ] **Step 1: Write failing tests for the transition and public focus API**

Create `app/lib/options-dialog-focus.test.ts`:

```ts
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
```

Add a focused test in `app/lib/dos-emulator.test.ts`:

```ts
it("focuses its canvas without sending emulator input", () => {
  const canvas = makeCanvas();
  const emulator = Object.assign(Object.create(DosEmulatorClass.prototype), {
    canvas,
  }) as { focusInput: () => void };

  emulator.focusInput();

  expect(canvas.focus).toHaveBeenCalledWith({ preventScroll: true });
});
```

- [ ] **Step 2: Run the focused tests and verify RED**

Run:

```bash
npm test -- app/lib/options-dialog-focus.test.ts app/lib/dos-emulator.test.ts
```

Expected: FAIL because the helper module and public `focusInput()` method do not exist.

- [ ] **Step 3: Implement the pure close-transition helper**

Create `app/lib/options-dialog-focus.ts`:

```ts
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
```

- [ ] **Step 4: Expose the emulator-owned focus operation**

Add this public method next to the existing command-interface getter in `DosEmulator`:

```ts
focusInput(): void {
  if (!this.exiting) this.focusCanvas();
}
```

The method delegates to `focusCanvas()` and sends no `CommandInterface` input.

- [ ] **Step 5: Wire focus restoration after dialog removal**

In `app/routes/_index.tsx`, import `useLayoutEffect` and the helper. Initialize a transition ref beside `showOptions`:

```ts
const optionsOpenRef = useRef(showOptions);
```

Add the layout effect after emulator state setup:

```ts
useLayoutEffect(() => {
  optionsOpenRef.current = restoreDosFocusAfterOptionsChange(
    optionsOpenRef.current,
    showOptions,
    emulatorRef.current,
  );
}, [showOptions]);
```

Because layout effects run after the closing render commits, the dialog is no longer in the DOM when the canvas receives focus.

- [ ] **Step 6: Run the focused tests and typecheck**

Run:

```bash
npm test -- app/lib/options-dialog-focus.test.ts app/lib/dos-emulator.test.ts
npm run typecheck
```

Expected: both test files pass and TypeScript accepts the public method and route effect.

- [ ] **Step 7: Commit focus restoration**

```bash
git add app/lib/options-dialog-focus.ts app/lib/options-dialog-focus.test.ts app/lib/dos-emulator.ts app/lib/dos-emulator.test.ts app/routes/_index.tsx
git commit -m "fix(input): restore DOS focus after settings"
```

### Task 3: Change only the unsaved cycle default to 10,000

**Files:**
- Modify: `app/lib/cpu-cycles.test.ts`
- Modify: `app/lib/cpu-cycles.ts`
- Modify: `app/lib/options.test.ts`
- Modify: `app/lib/options.ts`
- Modify: `app/lib/bundle.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Produces: `DEFAULT_CYCLES = 10000`.
- Preserves: `parseOptions()` returns any valid stored numeric cycle value after clamping.
- Produces: `DOSBOX_CONF` containing `cycles=fixed 10000`.
- Produces: package version `1.1.46` for browser cache busting and PM2 metadata.

- [ ] **Step 1: Change assertions first**

In `app/lib/cpu-cycles.test.ts`, stop importing `LEGACY_DEFAULT_CYCLES` and assert:

```ts
it("exposes 10000 default and absolute step", () => {
  expect(DEFAULT_CYCLES).toBe(10000);
  expect(CYCLES_STEP).toBe(1000);
  expect(CYCLES_MIN).toBe(3000);
  expect(CYCLES_MAX).toBe(100000);
});

it("computes boot replay direction + step count vs the default", () => {
  expect(cyclesReplay(10000)).toEqual({ dir: "up", count: 0 });
  expect(cyclesReplay(20000)).toEqual({ dir: "up", count: 10 });
  expect(cyclesReplay(6000)).toEqual({ dir: "down", count: 4 });
  expect(cyclesReplay(0)).toEqual({ dir: "down", count: 7 });
});
```

In `app/lib/options.test.ts`, change the default expectation to 10,000 and replace the historical migration test with:

```ts
it("preserves valid saved cycle values when the default changes", () => {
  expect(parseOptions(JSON.stringify({ cycles: 20000 })).cycles).toBe(20000);
  expect(parseOptions(JSON.stringify({ cycles: 80000 })).cycles).toBe(80000);
});
```

In `app/lib/bundle.test.ts`, expect:

```ts
expect(DOSBOX_CONF).toContain("cycles=fixed 10000");
```

- [ ] **Step 2: Run cycle, option, and bundle tests and verify RED**

Run:

```bash
npm test -- app/lib/cpu-cycles.test.ts app/lib/options.test.ts app/lib/bundle.test.ts
```

Expected: FAIL on the 10,000 default/config assertions and on preserving stored 80,000.

- [ ] **Step 3: Change the source default and remove historical-value migration**

In `app/lib/cpu-cycles.ts`, update the comment and constants to:

```ts
// Default 10000 cycles is baked into dosbox.conf and used as the client
// display default. Step is an ABSOLUTE value so DOSBox and the client compute
// "1 click = +/-1000" identically.
export const DEFAULT_CYCLES = 10000;
export const CYCLES_STEP = 1000;
```

Delete `LEGACY_DEFAULT_CYCLES`.

In `app/lib/options.ts`, remove the legacy constant import and parse cycles with:

```ts
cycles: typeof obj.cycles === "number"
  ? clampCycles(obj.cycles)
  : DEFAULT_OPTIONS.cycles,
```

- [ ] **Step 4: Run the focused tests and verify GREEN**

Run:

```bash
npm test -- app/lib/cpu-cycles.test.ts app/lib/options.test.ts app/lib/bundle.test.ts
```

Expected: all three test files pass, with 10,000 used only when no valid saved value exists.

- [ ] **Step 5: Bump the release version**

Change the root version and root package entry from `1.1.45` to `1.1.46` in `package.json` and `package-lock.json`. Do not change dependency versions.

- [ ] **Step 6: Build and verify the cache-busting version**

Run:

```bash
npm run typecheck
npm run build
rg -n '1\.1\.46' build/client/assets/package-*.js
```

Expected: typecheck/build pass and the emitted package chunk contains `1.1.46` exactly once.

- [ ] **Step 7: Commit cycle default and release version**

```bash
git add app/lib/cpu-cycles.test.ts app/lib/cpu-cycles.ts app/lib/options.test.ts app/lib/options.ts app/lib/bundle.test.ts package.json package-lock.json
git commit -m "fix(config): default DOS cycles to 10000"
```

### Task 4: Review, verify, integrate, and deploy

**Files:**
- Verify: all files changed since the design and implementation-plan commits
- Deploy: `/home/gcjjyy/lab/dosbox` on `pcnhost`

**Interfaces:**
- Consumes: the completed commits from Tasks 1–3.
- Produces: reviewed `origin/main`, PM2 process `dosbox` online at version 1.1.46, and externally served updated assets.

- [ ] **Step 1: Run complete local verification**

```bash
npm test
npm run typecheck
npm run build
bash scripts/wasm/verify-wasm.sh
git diff --check origin/main..HEAD
git status --short --branch
```

Expected: all tests pass, build/typecheck/WASM verification exit 0, no whitespace errors, and the worktree is clean.

- [ ] **Step 2: Request a read-only code review**

Use `superpowers:requesting-code-review` with the range from the implementation base to `HEAD`. Require explicit review of target-based touch ownership, focus-only restoration, saved-value preservation, default/config consistency, and absence of audio/WASM regressions. Fix every Critical or Important finding before continuing.

- [ ] **Step 3: Finish the branch using the user's established integration choice**

Use `superpowers:finishing-a-development-branch`. The user previously selected local merge to `main` followed by `origin/main` push and production deployment. Fast-forward merge only, rerun `npm test` on merged `main`, then clean up the owned `.worktrees/` worktree and feature branch.

- [ ] **Step 4: Push through pcnhost's authenticated GitHub session**

Verify `/home/gcjjyy/lab/dosbox` is clean and at the expected base. Transfer only the new commit range in a verified Git bundle, fast-forward the server checkout, and run:

```bash
git push origin main
git rev-parse HEAD
git ls-remote origin refs/heads/main
```

Expected: server `HEAD` and `origin/main` are identical.

- [ ] **Step 5: Verify and restart production**

On pcnhost:

```bash
npm install
npm test
npm run typecheck
npm run build
bash scripts/wasm/verify-wasm.sh
pm2 restart dosbox
pm2 show dosbox --no-color
```

Expected: 0 failures; PM2 reports `online`, version `1.1.46`, and the deployed revision.

- [ ] **Step 6: Verify externally served production state**

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://dosbox.oscc.kr/
curl -fsSL https://dosbox.oscc.kr/ | grep -o 'assets/[^" ]*\.js' | sort -u
```

Expected: HTTP 200 and client assets from the new build. Use the in-app browser for tablet-sized interaction if a browser instance is available; otherwise report that a real-device touch/focus check remains for the user.
