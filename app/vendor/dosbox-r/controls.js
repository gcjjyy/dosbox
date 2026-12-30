// Gamepad "standard" mapping: A/B/X/Y, then D-pad up/down/left/right.
// Retain the original eight bits. The worker can also wrap buttons 4–11
// and any additional host buttons across the emulated switches.
const buttonBits = [0, 1, 2, 3, 8, 9, 10, 11, 12, 13, 14, 15, 4, 5, 6, 7];

function sendPad(vm, slot, pad) {
  const axes = new Float32Array(4);
  let mask = 0;
  if (pad) {
    for (let i = 0; i < axes.length; i++) {
      const value = pad.axes[i];
      if (Number.isFinite(value)) axes[i] = Math.min(1, Math.max(-1, value));
    }
    for (let i = 0; i < Math.min(32, pad.buttons.length); i++) {
      if (pad.buttons[i]?.pressed) mask |= 1 << (buttonBits[i] ?? i);
    }
  }
  vm.gamepad(slot, !!pad, axes, mask);
}

/** Bind a focusable canvas after boot. Call the returned function before destroying the VM. */
export function attachControls(vm, canvas, { keyboard = true, keys = {}, gamepads = true } = {}) {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const held = new Map(); // physical code -> emulated code
  const slots = [null, null]; // retain each controller's index while connected
  const listeners = [];
  let frame;

  function listen(target, type, handler) {
    target.addEventListener(type, handler);
    listeners.push(() => target.removeEventListener(type, handler));
  }

  function keyDown(event) {
    const source = event.code;
    if (!source || event.metaKey || (event.shiftKey && source === "Tab")) return;
    const code = Object.hasOwn(keys, source) ? keys[source] : source;
    if (!code) return;
    event.preventDefault();
    if (event.repeat || held.has(source)) return;
    const alreadyDown = [...held.values()].includes(code);
    held.set(source, code);
    // A remapped key must type the destination character, not the original.
    if (!alreadyDown) vm.key(code, true, code === source ? event.key : "",
      code === source && event.getModifierState("AltGraph"));
  }

  function keyUp(event) {
    const code = held.get(event.code);
    if (!code) return;
    event.preventDefault();
    held.delete(event.code);
    if (![...held.values()].includes(code)) vm.key(code, false);
  }

  function stop() {
    if (held.size) vm.releaseInput();
    held.clear();
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    frame = undefined;
    for (let slot = 0; slot < slots.length; slot++) {
      if (slots[slot] !== null) sendPad(vm, slot, null);
      slots[slot] = null;
    }
  }

  function poll() {
    frame = undefined;
    if (doc.activeElement !== canvas || doc.hidden || !doc.hasFocus()) return stop();
    let pads;
    try {
      pads = win.navigator.getGamepads();
    } catch {
      // Embedding policies may prohibit the Gamepad API.
      pads = [];
    }
    const standard = pad => pad?.connected && pad.mapping === "standard";
    for (let slot = 0; slot < slots.length; slot++) {
      if (slots[slot] !== null && !standard(pads[slots[slot]])) {
        sendPad(vm, slot, null);
        slots[slot] = null;
      }
    }
    for (const pad of pads) {
      if (!standard(pad) || slots.includes(pad.index)) continue;
      const free = slots.indexOf(null);
      if (free < 0) break;
      slots[free] = pad.index;
    }
    for (let slot = 0; slot < slots.length; slot++) {
      if (slots[slot] !== null) sendPad(vm, slot, pads[slots[slot]]);
    }
    // Poll while connected so a held stick is restored after unpausing.
    if (slots.some(index => index !== null)) frame = win.requestAnimationFrame(poll);
  }

  function checkFocus() {
    if (doc.hidden || doc.activeElement !== canvas || !doc.hasFocus()) stop();
    else if (gamepads && win.navigator.getGamepads && frame === undefined) poll();
  }

  if (keyboard) {
    listen(canvas, "keydown", keyDown);
    listen(canvas, "keyup", keyUp);
  }
  if (gamepads) {
    listen(canvas, "focus", checkFocus);
    listen(win, "focus", checkFocus);
    listen(win, "gamepadconnected", checkFocus);
  }
  listen(canvas, "blur", stop);
  listen(win, "blur", stop);
  listen(doc, "visibilitychange", checkFocus);
  checkFocus();
  return () => {
    for (const remove of listeners.splice(0)) remove();
    stop();
  };
}

// DOSBox-X .map events name the guest key. Each quoted binding identifies
// a host key by SDL2 scancode or legacy SDL1 keysym.
const events = new Map();
const sdl2 = new Map();
const sdl1 = new Map();
function register(name, code, scan, sym) {
  events.set("key_" + name, code);
  sdl2.set(scan, code);
  sdl1.set(sym, code);
}
for (let i = 0; i < 26; i++) {
  const name = String.fromCharCode(97 + i);
  register(name, "Key" + name.toUpperCase(), 4 + i, 97 + i);
}
for (let i = 0; i < 10; i++) {
  register(i, "Digit" + i, i ? 29 + i : 39, 48 + i);
  register("kp_" + i, "Numpad" + i, i ? 88 + i : 98, 256 + i);
}
for (let i = 1; i <= 12; i++) register("f" + i, "F" + i, 57 + i, 281 + i);
for (const entry of [
  ["enter", "Enter", 40, 13], ["esc", "Escape", 41, 27], ["bspace", "Backspace", 42, 8],
  ["tab", "Tab", 43, 9], ["space", "Space", 44, 32], ["minus", "Minus", 45, 45],
  ["equals", "Equal", 46, 61], ["lbracket", "BracketLeft", 47, 91], ["rbracket", "BracketRight", 48, 93],
  ["backslash", "Backslash", 49, 92], ["semicolon", "Semicolon", 51, 59], ["quote", "Quote", 52, 39],
  ["grave", "Backquote", 53, 96], ["comma", "Comma", 54, 44], ["period", "Period", 55, 46],
  ["slash", "Slash", 56, 47], ["capslock", "CapsLock", 57, 301], ["printscreen", "PrintScreen", 70, 316],
  ["scrolllock", "ScrollLock", 71, 302], ["insert", "Insert", 73, 277], ["home", "Home", 74, 278],
  ["pageup", "PageUp", 75, 280], ["delete", "Delete", 76, 127], ["end", "End", 77, 279],
  ["pagedown", "PageDown", 78, 281], ["right", "ArrowRight", 79, 275], ["left", "ArrowLeft", 80, 276],
  ["down", "ArrowDown", 81, 274], ["up", "ArrowUp", 82, 273], ["numlock", "NumLock", 83, 300],
  ["kp_divide", "NumpadDivide", 84, 267], ["kp_multiply", "NumpadMultiply", 85, 268],
  ["kp_minus", "NumpadSubtract", 86, 269], ["kp_plus", "NumpadAdd", 87, 270],
  ["kp_enter", "NumpadEnter", 88, 271], ["kp_period", "NumpadDecimal", 99, 266],
  ["lessthan", "IntlBackslash", 100, 60], ["lctrl", "ControlLeft", 224, 306],
  ["lshift", "ShiftLeft", 225, 304], ["lalt", "AltLeft", 226, 308], ["rctrl", "ControlRight", 228, 305],
  ["rshift", "ShiftRight", 229, 303], ["ralt", "AltRight", 230, 307],
]) register(...entry);

/** Read plain keyboard mappings from DOSBox-X. No file lookup or command execution. */
export function parseMapper(text, format) {
  const lines = text.split(/\r\n?|\n/).map(line => line.trim());
  const sections = new Set(lines.filter(line => /^\[sdl[12]\]$/i.test(line)).map(line => line.slice(1, -1).toLowerCase()));
  format ??= sections.has("sdl1") && !sections.has("sdl2") ? "sdl1" : "sdl2";
  if (format !== "sdl1" && format !== "sdl2") throw new TypeError("Expected sdl1 or sdl2");
  const codes = format === "sdl1" ? sdl1 : sdl2;
  const warnings = [];
  const keys = {};
  let active = true, other = 0;
  if (sections.size && !sections.has(format)) warnings.push("No [" + format + "] section");
  for (const [i, line] of lines.entries()) {
    if (!line || /^[#;]/.test(line)) continue;
    const warn = message => warnings.push("Line " + (i + 1) + ": " + message);
    if (line.startsWith("[")) {
      active = line.toLowerCase() === "[" + format + "]";
      if (!/^\[sdl[12]\]$/i.test(line)) warn("unsupported mapper section");
      continue;
    }
    if (!active) continue;
    const name = line.split(/\s/, 1)[0].toLowerCase();
    if (!name.startsWith("key_")) { other++; continue; }
    const guest = events.get(name);
    if (!guest) { warn("unknown guest key " + name); continue; }
    const bindings = line.slice(name.length).trim();
    if (!bindings) {
      // An unbound event may still be a source for another guest key.
      if (!Object.hasOwn(keys, guest)) keys[guest] = null;
      continue;
    }
    const parts = bindings.split('"');
    if (!(parts.length % 2) || parts.some((part, j) => !(j % 2) && part.trim())) {
      warn("expected quoted bindings for " + name);
      continue;
    }
    for (let j = 1; j < parts.length; j += 2) {
      const match = /^key\s+(\d+)$/i.exec(parts[j].trim());
      const source = match && codes.get(Number(match[1]));
      if (!source) { warn("unsupported binding for " + name); continue; }
      if (keys[source] && keys[source] !== guest) {
        warn("multiple targets for " + source + ", using one remap");
        if (source === guest) continue;
      }
      keys[source] = guest;
    }
  }
  if (other) warnings.push("Skipped " + other + " non-keyboard mapper events");
  return { keys, warnings };
}
