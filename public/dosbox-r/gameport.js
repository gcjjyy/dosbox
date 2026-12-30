// Translate the two physical browser pads before the Rust game port reads
// them. Inputs arrive at the host refresh rate. Autofire runs on VM ticks.
const neutral = new Float32Array(4);
const pollMs = 21; // DOSBox-X polls after more than 20 integer milliseconds.

function profile(options, pad, stick) {
  return {
    deadzone: options[`joy${pad}deadzone${stick}`] ?? (options.deadzone ?? 10) / 100,
    response: options[`joy${pad}response${stick}`] ?? 1,
  };
}

// The mapper removes a circular deadzone, scales the remaining travel and
// applies a signed power curve to each axis. The translator turns off the
// core's common deadzone whenever the worker handles individual sticks.
function calibrate(axes, i, { deadzone, response }) {
  const radius = Math.hypot(axes[i], axes[i + 1]);
  if (radius <= deadzone) {
    axes[i] = axes[i + 1] = 0;
    return;
  }
  const scale = (radius - deadzone) / ((1 - deadzone) * radius);
  for (let j = i; j < i + 2; j++) {
    const v = axes[j];
    axes[j] = Math.sign(v) * Math.min(1, Math.abs(v) * scale) ** response;
  }
}

function switches(buttons, count, wrap) {
  // Restore the browser indices for shoulder, trigger and stick buttons.
  // Leave out the D-pad as it operates the stick or hat.
  let physical = (buttons & 0xffff000f) | ((buttons >>> 4) & 0xff0);
  if (!wrap) return physical & ((1 << count) - 1);
  let held = 0;
  for (let i = 0; physical; i++, physical >>>= 1) {
    if (physical & 1) held |= 1 << (i % count);
  }
  return held;
}

// CH Flightstick sends the highest-priority direction or button as a
// combination of four switches. The first hat takes priority over buttons.
function chSwitches(held, hat) {
  if (hat & 0x10) return 15; // up
  if (hat & 0x20) return 7;  // down
  if (hat & 0x40) return 3;  // left
  if (hat & 0x80) return 11; // right
  if (held & 16) return 5;
  if (held & 32) return 9;
  return held & -held; // lowest numbered face button
}

// Thrustmaster FCS sends the hat through the fourth axis. On entry to
// a diagonal, prefer the new direction over the previously held one.
function fcsPosition(hat, previous) {
  const up = hat & 0x10, down = hat & 0x20;
  if (hat & 0x40) {
    if (up) return previous < 0 ? 0.5 : -1;
    if (down) return previous > 0.2 ? 0 : 0.5;
    return 0.5;
  }
  if (hat & 0x80) {
    if (up) return previous < -0.7 ? -0.5 : -1;
    if (down) return previous < -0.2 ? 0 : -0.5;
    return -0.5;
  }
  return up ? -1 : down ? 0 : 1;
}

export function createGameport(machine, options) {
  if (!options) {
    // Native profiles (including DOSCONFIG changes) need no JS processing.
    return {
      set(slot, connected, axes, buttons) {
        machine.set_gamepad(slot, connected, axes, buttons & 0xff);
      },
      tick() {},
    };
  }

  const { joysticktype = "auto", autofire, buttonwrap, swap34 } = options;
  const secondOnly = joysticktype === "4axis_2";
  const fcs = joysticktype === "fcs", ch = joysticktype === "ch";
  let previousHat = 0, position = 1;
  const calibrated = fcs || Object.keys(options).some(key => /^joy[12](deadzone|response)/.test(key));
  const profiles = [profile(options, 1, 1), profile(options, 1, 2), profile(options, 2, 1)];
  const pads = [0, 1].map(slot => ({
    map: [0, 1, 2, 3].map(i => options[`joy${slot + 1}axis${i}`] ?? i),
    axes: new Float32Array(4), input: null, held: 0, firing: 0, next: 0,
  }));

  function set(slot, connected, axes, buttons) {
    if ((secondOnly && slot === 0) || ((fcs || ch) && slot === 1)) return;
    const pad = pads[slot];
    if (connected) {
      pad.input = { axes, buttons };
    } else {
      pad.input = null;
      previousHat = 0;
      position = 1;
      pad.held = pad.firing = pad.next = 0;
      machine.set_gamepad(secondOnly ? 0 : slot, false, neutral, 0);
    }
  }

  // FCS idle is +1 on the hat wire. Zero would look like a held Down.
  const restingHat = { axes: neutral, buttons: 0 };
  function tick(now) {
    const dual = joysticktype === "2axis" || (joysticktype === "auto" && pads.every(pad => pad.input));
    for (let slot = 0; slot < pads.length; slot++) {
      const pad = pads[slot];
      const { axes, map } = pad;
      const input = pad.input ?? (fcs && slot === 0 ? restingHat : null);
      if (!input) continue;
      for (let i = 0; i < 4; i++) {
        const v = input.axes[map[i]];
        axes[i] = Number.isFinite(v) ? Math.min(1, Math.max(-1, v)) : 0;
      }
      if (calibrated) {
        calibrate(axes, 0, profiles[dual && slot === 1 ? 2 : 0]);
        if (!dual) calibrate(axes, 2, profiles[1]);
      }
      let hat = input.buttons & 0xf0;
      let held = switches(input.buttons, ch ? 6 : dual ? 2 : 4, buttonwrap);
      if (fcs) {
        if (hat !== previousHat) position = fcsPosition(hat, position);
        previousHat = hat;
        axes[3] = position;
        hat = 0;
      } else if (ch) {
        held = chSwitches(held, hat);
        hat = 0;
      }
      if (swap34 && !dual) {
        [axes[2], axes[3]] = [axes[3], axes[2]];
      } else if (swap34 && slot === 1) {
        [axes[0], axes[1]] = [axes[1], axes[0]];
        hat = ((hat & 0x30) << 2) | ((hat & 0xc0) >>> 2);
      }
      if (autofire && !ch) {
        if (now >= pad.next) {
          pad.firing = held & ~pad.firing;
          pad.next = now + pollMs;
        } else {
          // New presses and releases take effect between repeat pulses.
          pad.firing = held & (pad.firing | ~pad.held);
        }
        pad.held = held;
        held = pad.firing;
      }
      machine.set_gamepad(secondOnly ? 0 : slot, true, axes, hat | held);
    }
  }

  return { set, tick };
}
