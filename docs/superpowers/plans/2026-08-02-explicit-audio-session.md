# DOSBOX Explicit Audio Session Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the DOSBOX audio prompt the sole initial audio activator, keep a successful activation for the document lifetime, and prevent prompt/audio state disagreement.

**Architecture:** A document-scoped `AudioSession` owns the custom Web Audio context. `DosEmulator` attaches and detaches only its AudioWorklet node, while the route derives prompt visibility from both shared-context state and emulator output readiness.

**Tech Stack:** TypeScript 5.9, React 19, React Router 7, Vitest 2, DOSBox 0.74-3 Emscripten runtime, AudioWorklet, Web Audio API

## Global Constraints

- Only the **탭하여 음소거 해제** button may perform the initial unlock.
- Canvas, mouse, touch, virtual/physical keyboard, startup, and global page events must not perform the initial unlock.
- Same-document navigation and emulator recreation reuse the successful audio session; full reload resets it.
- Prompt visibility follows actual context state and output readiness, without user-agent exceptions or timers.
- Keep the custom AudioWorklet path as the authoritative output path.

## File Map

- Create `app/lib/audio-session.ts`: document-scoped shared context and explicit unlock state machine.
- Create `app/lib/audio-session.test.ts`: state-machine and prompt-policy tests.
- Create `app/lib/use-audio-session-state.ts`: React state adapter.
- Create `app/lib/dos-audio-gate.ts`: explicit-unlock orchestration between the session and emulator output.
- Create `app/lib/dos-audio-gate.test.ts`: protects button-only preparation and later-session attachment.
- Modify `app/lib/dos-emulator.ts`: use the shared context, remove global gesture unlock, and report output readiness.
- Modify `app/components/DosFrame.tsx`: forward emulator audio-output readiness to the route.
- Modify `app/routes/_index.tsx`: derive prompt visibility instead of maintaining a timer/browser exception.

---

### Task 1: Document-scoped audio session and prompt policy

**Files:**
- Create: `app/lib/audio-session.test.ts`
- Create: `app/lib/audio-session.ts`
- Create: `app/lib/use-audio-session-state.ts`

**Interfaces:**
- Produces: `AudioSession`, `AudioSessionState`, `audioSession`.
- Produces: `audioPromptRequired(engineReady, outputReady, state)`.
- Produces: `useAudioSessionState(): AudioSessionState`.

- [ ] **Step 1: Write failing tests for explicit-only activation and UI policy**

```ts
import { describe, expect, it, vi } from "vitest";
import { AudioSession, audioPromptRequired } from "./audio-session";

class FakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  resumeError: Error | null = null;
  resume = vi.fn(async () => {
    if (this.resumeError) throw this.resumeError;
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
    this.dispatchEvent(new Event("statechange"));
  });
}

function makeSession() {
  const context = new FakeAudioContext();
  return {
    context,
    session: new AudioSession(() => context as unknown as AudioContext),
  };
}

describe("AudioSession", () => {
  it("does not resume when the emulator only acquires its context", () => {
    const { context, session } = makeSession();
    expect(session.getContext()).toBe(context);
    expect(context.resume).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toBe("locked");
  });

  it("suspends a context that auto-runs before explicit unlock", async () => {
    const { context, session } = makeSession();
    context.state = "running";
    session.getContext();
    await Promise.resolve();
    expect(context.suspend).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toBe("locked");
  });

  it("becomes running only after a successful explicit unlock", async () => {
    const { context, session } = makeSession();
    await expect(session.unlock()).resolves.toBe(true);
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot()).toBe("running");
  });

  it("keeps the prompt after a failed unlock or incomplete output", async () => {
    const { context, session } = makeSession();
    context.resumeError = new Error("blocked");
    await expect(session.unlock()).resolves.toBe(false);
    expect(audioPromptRequired(true, false, session.getSnapshot())).toBe(true);
    expect(audioPromptRequired(true, false, "running")).toBe(true);
  });

  it("hides the prompt only for a running context with ready output", () => {
    expect(audioPromptRequired(false, false, "locked")).toBe(false);
    expect(audioPromptRequired(true, true, "running")).toBe(false);
    expect(audioPromptRequired(true, true, "suspended")).toBe(true);
  });

  it("reuses the same context after the first consumer releases its nodes", async () => {
    const { context, session } = makeSession();
    await session.unlock();
    expect(session.getContext()).toBe(context);
    expect(session.getContext()).toBe(context);
  });
});
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `npm test -- app/lib/audio-session.test.ts`

Expected: FAIL because `./audio-session` does not exist.

- [ ] **Step 3: Implement the minimal session and React adapter**

Implement these exact exports:

```ts
export type AudioSessionState = "locked" | "running" | "suspended" | "interrupted" | "closed" | "unavailable";

export class AudioSession {
  constructor(createContext?: () => AudioContext);
  getContext(): AudioContext;
  unlock(): Promise<boolean>;
  getSnapshot: () => AudioSessionState;
  subscribe: (listener: () => void) => () => void;
}

export const audioSession: AudioSession;
export function audioPromptRequired(
  engineReady: boolean,
  outputReady: boolean,
  state: AudioSessionState,
): boolean;
```

The singleton is lazy, never calls `resume()` from `getContext()`, suspends an
unexpectedly auto-running context until an explicit unlock is in progress, marks an
initial unlock successful only for an actual `running` state, and notifies on
`statechange`. The React adapter uses `useSyncExternalStore` with `"locked"` as
the server snapshot.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `npm test -- app/lib/audio-session.test.ts`

Expected: PASS with six tests.

- [ ] **Step 5: Commit the session task**

```bash
git add app/lib/audio-session.ts app/lib/audio-session.test.ts app/lib/use-audio-session-state.ts
git commit -m "feat(audio): add document audio session"
```

### Task 2: Move DOSBOX output onto the shared session

**Files:**
- Create: `app/lib/dos-audio-gate.test.ts`
- Create: `app/lib/dos-audio-gate.ts`
- Modify: `app/lib/dos-emulator.ts:390-420,614-749,948-986`

**Interfaces:**
- Consumes: `audioSession.getContext()`, `audioSession.unlock()`, and `audioSession.getSnapshot()`.
- Produces: `DosAudioGate.unlock()` and `DosAudioGate.attachIfUnlocked()`.
- Adds: `DosEmulatorOpts.onAudioState?: (ready: boolean) => void`.
- Preserves: `unlockAudio(): Promise<boolean>` and `isAudioRunning(): boolean` as route-facing APIs.

- [ ] **Step 1: Write failing gate tests for button-only output preparation**

Use a real `AudioSession` with the Task 1 fake context. Assert on gate results
and output-preparation side effects:

```ts
import { describe, expect, it, vi } from "vitest";
import { AudioSession } from "./audio-session";
import { DosAudioGate } from "./dos-audio-gate";

class GateFakeAudioContext extends EventTarget {
  state: AudioContextState = "suspended";
  onResume: (() => void) | null = null;
  resume = vi.fn(async () => {
    this.onResume?.();
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
}

function makeSession() {
  const context = new GateFakeAudioContext();
  const session = new AudioSession(() => context as unknown as AudioContext);
  return { context, session };
}

it("does not prepare output before the explicit button unlock", async () => {
  const { session } = makeSession();
  const prepareOutput = vi.fn(async () => true);
  const gate = new DosAudioGate(session, prepareOutput);
  await expect(gate.attachIfUnlocked()).resolves.toBe(false);
  expect(prepareOutput).not.toHaveBeenCalled();
});

it("unlocks first and then prepares output", async () => {
  const { context, session } = makeSession();
  const order: string[] = [];
  context.onResume = () => order.push("resume");
  const gate = new DosAudioGate(session, async () => {
    order.push("prepare");
    return true;
  });
  await expect(gate.unlock()).resolves.toBe(true);
  expect(order).toEqual(["resume", "prepare"]);
});

it("attaches a later output without a second resume", async () => {
  const { context, session } = makeSession();
  const first = new DosAudioGate(session, async () => true);
  await first.unlock();
  const prepareLater = vi.fn(async () => true);
  const later = new DosAudioGate(session, prepareLater);
  await expect(later.attachIfUnlocked()).resolves.toBe(true);
  expect(context.resume).toHaveBeenCalledTimes(1);
  expect(prepareLater).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Run the focused gate test and verify RED**

Run: `npm test -- app/lib/dos-audio-gate.test.ts`

Expected: FAIL because `./dos-audio-gate` does not exist.

- [ ] **Step 3: Implement the gate and replace emulator-owned activation**

Implement this gate API:

```ts
export class DosAudioGate {
  constructor(
    session: AudioSession,
    prepareOutput: () => Promise<boolean>,
    resumeLegacyOutput?: () => void,
  );
  unlock(): Promise<boolean>;
  attachIfUnlocked(): Promise<boolean>;
}
```

`unlock()` calls `session.unlock()`, stops on `false`, invokes the optional
legacy callback, then awaits `prepareOutput()`. `attachIfUnlocked()` calls only
`prepareOutput()` when the session snapshot is already `running`; otherwise it
returns `false` without side effects.

In `DosEmulator`:

- remove `gestureUnlock`, `setupAudioUnlock()`, `removeAudioUnlockListeners()`,
  and their boot/teardown calls;
- remove input calls to `resumeAudioIfNeeded()` and remove that method;
- make `setupAudio()` assign `this.audioCtx = audioSession.getContext()` rather
  than constructing a context;
- remove internal pre-worklet `resume()` attempts and `statechange` resume
  listeners;
- create a `DosAudioGate` whose preparation callback initializes the worklet
  node and whose legacy callback resumes the SDL context;
- make `unlockAudio()` run `audioGate.unlock()` through the existing
  `SingleFlight`;
- call `onAudioState(true)` only when the shared context is running and the
  AudioWorklet node is connected;
- when booting into an already-running session, initialize the worklet without
  asking for another gesture;
- on destroy, send `reset`, disconnect the node, call `onAudioState(false)`, and
  release instance references without closing the session context;
- keep legacy SDL resume calls in the gate's explicit legacy callback so they
  remain unreachable from `attachIfUnlocked()`.

Update `isAudioRunning()` to require both a `running` shared session and a live
`audioNode`.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `npm test -- app/lib/audio-session.test.ts app/lib/dos-audio-gate.test.ts app/lib/single-flight.test.ts`

Expected: PASS.

Run: `npm run typecheck`

Expected: PASS with no diagnostics.

- [ ] **Step 5: Commit the emulator integration**

```bash
git add app/lib/dos-audio-gate.ts app/lib/dos-audio-gate.test.ts app/lib/dos-emulator.ts
git commit -m "fix(audio): reuse the document audio context"
```

### Task 3: Derive DOSBOX prompt state from context and output

**Files:**
- Modify: `app/components/DosFrame.tsx:12-25,182-404`
- Modify: `app/routes/_index.tsx:1-245`

**Interfaces:**
- Consumes: `useAudioSessionState()` and `audioPromptRequired()` from Task 1.
- Consumes: `DosEmulatorOpts.onAudioState(ready)` from Task 2 through `DosFrame`.
- Produces: prompt visibility that requires `emulatorReady` and stays visible until both context and output are ready.

- [ ] **Step 1: Thread output readiness through `DosFrame`**

Add `onAudioState?: (ready: boolean) => void` to `DosFrameProps` and pass it to
the `DosEmulator` constructor. Include it in the boot effect dependency list.
On teardown, invoke `onAudioState(false)` after the emulator is detached.

- [ ] **Step 2: Replace local timer/browser state in the route**

In `_index.tsx`:

- remove `isDesktopChrome`, `audioPromptTimerRef`, and `audioPromptVisible`;
- add `emulatorReady` and `audioOutputReady` booleans;
- read `audioState` from `useAudioSessionState()`;
- set `emulatorReady` in `onReady` and reset both readiness flags when the
  emulator becomes `null`;
- pass `setAudioOutputReady` to `DosFrame.onAudioState`;
- render `canvasOverlay` only when
  `audioPromptRequired(emulatorReady, audioOutputReady, audioState)`;
- keep `audioUnlocking` during `emu.unlockAudio()` and do not hide the prompt
  manually; the context/output callbacks are authoritative;
- set status to `"오디오 장치 준비 중"` when `unlockAudio()` returns `false`.

- [ ] **Step 3: Run all DOSBOX verification**

Run: `npm test`

Expected: all tests PASS.

Run: `npm run typecheck`

Expected: PASS with no diagnostics.

Run: `npm run build`

Expected: production client and server bundles build successfully.

- [ ] **Step 4: Commit the route behavior**

```bash
git add app/components/DosFrame.tsx app/routes/_index.tsx
git commit -m "fix(audio): derive unlock prompt from output state"
```

### Task 4: Deploy and smoke-check DOSBOX

**Files:**
- No source files.

**Interfaces:**
- Consumes: verified commits from Tasks 1-3.
- Produces: the production deployment at `https://dosbox.oscc.kr/`.

- [ ] **Step 1: Confirm the local and pcnhost worktrees are clean**

Run locally: `git status --short --branch`

Run on pcnhost in `/home/gcjjyy/lab/dosbox`: `git status --short --branch`

Expected: no uncommitted paths in either checkout.

- [ ] **Step 2: Push and fast-forward pcnhost**

Run locally: `git push origin main`

Run on pcnhost: `git pull --ff-only origin main`

Expected: both checkouts point at the same implementation commit.

- [ ] **Step 3: Build and restart production**

Run on pcnhost:

```bash
npm install
npm test
npm run typecheck
npm run build
pm2 restart dosbox
pm2 show dosbox
```

Expected: commands succeed and PM2 reports `dosbox` online.

- [ ] **Step 4: Verify HTTP and interactive behavior**

Run: `curl -fsS -o /dev/null -w '%{http_code}\n' https://dosbox.oscc.kr/`

Expected: `200`.

In a connected browser, verify: fresh load shows the prompt after boot;
canvas/mouse/touch/keyboard input does not dismiss it; the prompt button enables
sound and disappears; same-document emulator recreation keeps it dismissed;
full reload shows it again.
