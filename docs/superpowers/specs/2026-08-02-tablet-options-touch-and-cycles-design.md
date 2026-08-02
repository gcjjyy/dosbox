# Tablet Options Touch Isolation and Cycle Default — Design

**Date:** 2026-08-02  
**Status:** Approved

## Problem

On touch-capable tablets, controls in the options dialog do not respond
reliably and the same gesture is delivered to the DOS canvas behind the
dialog. Desktop mouse input is not affected. The configured CPU cycle default
is also 20,000, but the desired default is 10,000.

When the options dialog closes, input should return immediately to DOSBox
without requiring an extra tap. Closing the dialog must restore focus only; it
must not replay the closing gesture as a DOS mouse click.

## Root Cause

`DosEmulator` registers capture-phase `touchstart`, `touchmove`, `touchend`,
and `touchcancel` listeners on `window`. The first touch is classified as a
canvas touch using only its screen coordinates. Because the options dialog is
positioned above the canvas, a dialog control can have coordinates inside the
canvas rectangle even though its event target is part of the dialog.

The emulator then calls `preventDefault()`, preventing the browser from
producing the dialog control's click, and emits the corresponding DOS mouse
input. Mouse input works because its pointer listeners are attached directly
to the canvas rather than to `window`.

The cycle default is centralized in `app/lib/cpu-cycles.ts`, and is used by
both client options and the generated `dosbox.conf`. Existing option blobs can
contain any user-selected cycle value and must not be migrated when the
default changes.

## Decisions

- A touch gesture may begin DOS input only when its initial event target is the
  actual DOS canvas and its coordinates are inside that canvas.
- The existing capture-phase window listeners remain so a gesture that began
  on the canvas can continue to receive move and end events outside its bounds.
- The explicit audio-unlock overlay remains outside DOS touch handling.
- All non-canvas UI benefits from the target check, including the options and
  login dialogs, toolbar, and virtual keyboard.
- Closing the options dialog restores keyboard focus to the DOS canvas after
  the dialog has been removed from the DOM.
- The new unsaved default is 10,000 cycles. Every valid existing saved cycle
  value, including 20,000 and 80,000, remains unchanged.
- Release version becomes 1.1.46 so updated client and configuration assets use
  a fresh cache key.

## Design

### Touch ownership

`DosEmulator.handleTouchEvent` will validate the event target when processing
the first `down` event of a gesture. It will start `touchStartedOnCanvas` only
if the target is the emulator's canvas and the touch point is inside the
canvas rectangle. A touch beginning on any other element returns without
calling `preventDefault()`, focusing the canvas, or sending mouse commands to
DOSBox.

Once a gesture has legitimately begun on the canvas, existing single-touch,
two-finger, long-press, move, release, and cancellation behavior is unchanged.
This preserves off-canvas release tracking while preventing overlaid UI from
being mistaken for canvas input.

### Focus restoration

`DosEmulator` will expose a small public `focusInput()` method that delegates
to its existing ownership of the canvas focus operation. The index route will
observe the options state transition from open to closed in a layout effect.
After React has removed the dialog from the DOM, it will call
`emulatorRef.current?.focusInput()`.

The transition check prevents focus on the initial closed render. Opening the
dialog still focuses the dialog, and closing it restores only focus—no DOS
mouse or keyboard command is synthesized.

### Cycle default and persistence

`DEFAULT_CYCLES` becomes `10000`. The shared bundle configuration therefore
contains `cycles=fixed 10000`, while the UI's unsaved default displays 10,000.

Cycle parsing will no longer treat a particular historical value as an old
default to migrate. Any valid numeric saved value is clamped and retained.
Only a missing, malformed, or non-numeric value falls back to the new 10,000
default. Boot-time replay continues to calculate its delta from
`DEFAULT_CYCLES`, so saved values are restored relative to the new baked
configuration.

## Testing

- Add a regression test where a touch target is a dialog control whose
  coordinates overlap the canvas. Assert that the event is not prevented, the
  canvas is not focused, and no DOS mouse command is sent.
- Retain and extend the real-canvas touch test to prove canvas gestures still
  prevent the browser default and send DOS input.
- Test the public focus operation and the options open-to-closed transition
  contract without synthesizing DOS input.
- Update cycle tests to assert a 10,000 default and replay baseline.
- Update option parsing tests to prove saved 20,000 and 80,000 values remain
  unchanged.
- Update bundle tests to assert `cycles=fixed 10000`.
- Run the complete test suite, typecheck, production build, and WASM integrity
  verification before deployment.
- After deployment, verify version 1.1.46, PM2 status, HTTP response, and new
  production assets. Perform a real tablet check when an interactive browser
  or device is available.

## Out of Scope

- Changing DOS touch gestures or their timing.
- Sending the dialog-closing gesture to DOSBox.
- Migrating or deleting any existing user option value.
- Changes to audio, save data, authentication, or the WASM binary.
