# DOSBOX Explicit Audio Session Design

## Context

DOSBOX currently spreads audio activation across route state, a delayed prompt
timer, a desktop-Chrome user-agent exception, and global pointer, mouse, touch,
keyboard, and click listeners inside `DosEmulator`. These independent signals
can disagree with the actual custom `AudioContext`, leaving the prompt visible
while audio is running or hiding it after an unsuccessful resume. An
emulator-owned context is also closed on teardown, so its unlocked state cannot
survive future same-document route changes.

## Required Behavior

- A fresh document starts with audio locked.
- Only the **탭하여 음소거 해제** button may perform the initial unlock.
- Canvas presses, mouse/touch input, virtual or physical keys, and global page
  interactions must not perform the initial unlock.
- The prompt disappears only after the output context reaches `running`.
- A failed or suspended context keeps, or restores, the prompt.
- Same-document navigation and emulator recreation reuse the unlocked session.
- A full reload creates a new locked session.

## Design

Add a browser-only audio-session module whose singleton lifetime matches the
loaded JavaScript document. It owns one shared `AudioContext`, exposes its
observable state, and provides an explicit `unlock()` operation. Context
creation alone is not activation; only the prompt button may request the first
resume. If a browser creates the context in `running` state without that
explicit unlock, the session immediately suspends it before treating the
session as available to consumers.

`DosEmulator` will use this shared context for its AudioWorklet output. Emulator
destruction will reset and disconnect its worklet node but will not close the
session-owned context. A later emulator instance can attach a new worklet node
to the already-running context. Worklet setup may proceed after the explicit
unlock, or immediately for a later instance when the session is already
running.

The route will subscribe to the real session state and combine it with emulator
readiness to decide whether the prompt is shown. The current 1.2-second timer,
desktop-Chrome exception, and independent prompt boolean will be removed. The
button reports success only after the shared context reports `running`.

The emulator's global gesture-unlock listeners and input-triggered resume calls
will be removed. Automatic recovery is allowed only after a successful explicit
unlock; it must never convert a fresh locked session into an unlocked session.
The legacy SDL context may be resumed as part of the explicit button operation
when present, but the custom shared output context remains the source of truth
for prompt state.

## Error Handling

Unsupported Web Audio environments, AudioWorklet failures, and rejected resumes
leave the prompt visible and surface a concise status message. Context
`statechange` events are the authority for UI state. Teardown must unsubscribe
listeners and release emulator-owned nodes without closing the shared context.

## Testing and Verification

Focused tests will cover the initial locked state, explicit-only unlock,
successful and rejected resumes, state subscriptions, and shared-context reuse
across simulated emulator instances. Existing tests, TypeScript checks, and a
production build must pass before deployment. After deployment, the production
site will be checked for fresh-load prompting, successful dismissal, SPA
persistence, and reload reset.
