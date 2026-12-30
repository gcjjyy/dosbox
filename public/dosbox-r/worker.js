// All VM calls, including the synchronous guest disk interface, stay off
// the document thread. No shared memory or cross-origin isolation required.
import init, { Machine } from "./rust_dos_web.js";
import { toUpper, fromUpper } from "./overlay.js";
import { translateConfig } from "./config.js";
import { createGameport } from "./gameport.js";
import { localMedia } from "./media.js";

let machine, memory, gameport;
let audioPort, sent = 0, played = 0;

// The Rust mixer expects *unplayed* stereo frames at 44.1 kHz. Its empty
// queue recovery inserts silence, so never pass zero as a placeholder.
// Count in-flight transfers too. The worklet reports a cumulative cursor.
const targetFrames = 44100 / 25;
function connectAudio(port) {
  audioPort?.close();
  audioPort = port;
  sent = played = 0;
  if (port) port.onmessage = ({ data }) => {
    if (port === audioPort && data > played && data <= sent) played = data;
  };
}
let clock, lastRefresh, nextSave, dirty = false, changed = true;
const drives = new Map();
let firstError;
let mediaQueue = Promise.resolve();
let inSetup = false, pointerX = 0, pointerY = 0;
const modifiers = new Set();
let currentAspect, currentFilter;

// Leave host styling alone until the INI or the user requests a change.
function syncDisplay() {
  const aspect = machine.aspect(), filter = machine.filter();
  if (aspect !== currentAspect) postMessage({ type: "aspect", aspect });
  if (filter !== currentFilter) postMessage({ type: "filter", filter });
  currentAspect = aspect;
  currentFilter = filter;
}

function syncSettings() {
  const open = machine.settings_open();
  if (open !== inSetup) {
    inSetup = open;
    machine.release_input();
    modifiers.clear();
    postMessage({ type: "setup", open });
  }
  syncDisplay();
  const text = machine.take_saved_config();
  if (text !== undefined) postMessage({ type: "config", text });
  const drive = machine.take_image_request();
  if (drive !== undefined) postMessage({ type: "pick", drive });
}

function setupKey({ code, key, down, altGraph }) {
  if (/^(Control|Shift)(Left|Right)$/.test(code)) {
    if (down) modifiers.add(code);
    else modifiers.delete(code);
    return;
  }
  if (!down) return;
  const ctrl = !altGraph && (modifiers.has("ControlLeft") || modifiers.has("ControlRight"));
  const shift = modifiers.has("ShiftLeft") || modifiers.has("ShiftRight");
  const fallback = code === "Space" ? " " : code.replace(/^(Key|Digit)/, "");
  machine.settings_key(key || fallback, ctrl, shift);
  syncSettings();
}

function request(base, path, range) {
  const url = new URL(base);
  url.searchParams.set("op", range ? "read" : "list");
  url.searchParams.set("path", path);
  const xhr = new XMLHttpRequest();
  if (range) url.searchParams.set("version", range.version);
  xhr.open("GET", url.href, false);
  if (range) {
    xhr.responseType = "arraybuffer";
    xhr.setRequestHeader("Range", "bytes=" + range.start + "-" + (range.start + range.length - 1));
  }
  try {
    xhr.send();
    if (!range && xhr.status === 200) return xhr.responseText;
    if (range && xhr.status === 206 && xhr.response?.byteLength === range.length &&
        xhr.getResponseHeader("Content-Range")?.startsWith(
          "bytes " + range.start + "-" + (range.start + range.length - 1) + "/")) {
      return new Uint8Array(xhr.response);
    }
    throw new Error("Unexpected drive response " + xhr.status);
  } catch (error) {
    const message = path + ": " + error.message;
    firstError ??= message;
    postMessage({ type: "ioerror", message, status: xhr.status });
    throw error;
  }
}

async function boot({ drives: mounts, config, commands, refreshMs, trackChanges, trackAudio }) {
  ({ memory } = await init());
  const translated = translateConfig(config);
  machine = new Machine(translated.config, [], []);
  gameport = createGameport(machine, translated.gameport);
  if (translated.codePage) machine.set_code_page(translated.codePage);
  if (translated.autoBoxDraw !== undefined) machine.set_box_drawing(translated.autoBoxDraw);
  // Keep the device prebuffer separate from the mixer's adaptive target.
  // Hide this reserve from its drift controller, while still distinguishing
  // a low queue from a dry one. A low queue must never be padded.
  const reserve = Math.round(44.1 * (translated.prebuffer ?? 25));
  const interval = (translated.frameSkip ?? 0) + 1;
  let frame = 0, lastDrop = 0;
  for (const { drive, label, url, overlay, readonly } of mounts) {
    const list = path => request(url, path);
    const read = (path, version, start, length) => request(url, path, { version, start, length });
    machine.mount_remote(drive, label, list, read, String(drive), toUpper(overlay), readonly);
    drives.set(drive, true);
  }
  const warning = machine.boot([], commands, false);
  if (firstError) throw new Error(firstError);
  if (!translated.applyAspect) currentAspect = machine.aspect();
  if (!translated.applyFilter) currentFilter = machine.filter();
  syncDisplay();
  postMessage({ type: "ready", warnings: [...translated.warnings, ...machine.warnings(), ...(warning ? [warning] : [])] });
  lastRefresh = performance.now();
  nextSave = lastRefresh + 1000;
  const tick = () => {
    const start = performance.now();
    try {
      if (refreshMs && start - lastRefresh >= refreshMs) {
        for (const drive of drives.keys()) machine.refresh_remote(drive);
        lastRefresh = start;
      }
      gameport.tick(start);
      const pending = sent - played;
      const queued = pending === 0 ? 0 : Math.max(1, pending - reserve);
      changed = machine.run_frame(audioPort ? queued : targetFrames) || changed;
      if (inSetup || machine.settings_open()) syncSettings();
      const audio = machine.take_sound();
      if (audio.length && (audioPort || trackAudio)) {
        const n = audio.length / 2;
        const lead = audioPort && !pending ? reserve : 0;
        const samples = new Float32Array((n + lead) * 2);
        const left = translated.swapStereo ? n : 0;
        const right = n - left;
        for (let i = 0; i < n; i++) {
          samples[(lead + i) * 2] = audio[left + i];
          samples[(lead + i) * 2 + 1] = audio[right + i];
        }
        if (audioPort) {
          // The mixer may discard one or more complete packets. Mark
          // the next nonempty one so normal transients stay untouched.
          const drops = machine.sound_drops();
          if (pending && drops !== lastDrop) audioPort.postMessage("splice");
          lastDrop = drops;
          sent += n + lead;
          audioPort.postMessage(samples, [samples.buffer]);
        } else {
          postMessage({ type: "audio", samples }, [samples.buffer]);
        }
      }
      // Skip display transfers only. Keep running the CPU, audio and disk
      // notifications every tick. Retain the latest changed image meanwhile.
      const present = (frame++ % interval) === 0;
      if (changed && !dirty && present) {
        const width = machine.screen_width(), height = machine.screen_height();
        const ptr = machine.screen_pixels();
        const pixels = new Uint8ClampedArray(memory.buffer, ptr, width * height * 4).slice();
        postMessage({ type: "frame", pixels, width, height }, [pixels.buffer]);
        changed = false;
        dirty = true;
      }
      if (trackChanges && start >= nextSave) {
        const updated = new Set(machine.take_dir_changes().map(([scope]) => Number(scope)));
        for (const drive of updated) postMessage({ type: "changed", drive });
        nextSave = start + 1000;
      }
      if (machine.exit_requested()) {
        postMessage({ type: "exit" });
        return;
      }
      clock = setTimeout(tick, Math.max(0, 1000 / 60 - (performance.now() - start)));
    } catch (error) { fail(error); }
  };
  tick();
}

function fail(error) {
  clearTimeout(clock);
  postMessage({ type: "error", message: error.message || String(error) });
}

self.onmessage = ({ data: m }) => {
  try {
    if (m.type === "boot") { boot(m).catch(fail); return; }
    if (m.type === "audioPort") { connectAudio(m.port); return; }
    if (!machine) return;
    switch (m.type) {
      case "media":
        // Serialize asynchronous decompression with swaps and ejections.
        // A bad disk must never terminate the running VM.
        mediaQueue = mediaQueue.then(async () => {
          try {
            if (drives.has(m.drive)) throw new Error("Drive in use by a remote folder");
            const state = await localMedia(machine, Machine, m);
            postMessage({ type: "media", id: m.id, state },
              state instanceof Uint8Array ? [state.buffer] : []);
          } catch (e) {
            postMessage({ type: "media", id: m.id, error: e.message || String(e) });
          }
        });
        break;
      case "rendered": dirty = false; break;
      case "gamepad": gameport.set(m.slot, m.connected, m.axes, m.buttons); break;
      case "setup": machine.toggle_settings(); syncSettings(); break;
      case "stats": machine.toggle_overlay(); break;
      case "wheel": if (inSetup) machine.settings_wheel(m.notches); break;
      case "key":
        if (inSetup) { setupKey(m); break; }
        // Physical key_down normally interrupts auto-typing. Return must
        // follow the entire composed line even if the CPU is running slowly.
        if (m.down && (m.code === "Enter" || m.code === "NumpadEnter") && machine.typing()) {
          machine.type_text("\n");
          break;
        }
        if (m.down) machine.key_down(m.code, m.key, m.altGraph);
        else machine.key_up(m.code);
        break;
      case "move":
        pointerX = m.x * (machine.screen_width() - 1);
        pointerY = m.y * (machine.screen_height() - 1);
        if (!inSetup) machine.mouse_move(pointerX, pointerY);
        break;
      case "relative": if (!inSetup) machine.mouse_move_by(m.x, m.y); break;
      case "button":
        if (!inSetup) machine.mouse_button(m.button, m.down);
        else if (m.down && m.button === 0) {
          machine.settings_click(pointerX, pointerY);
          syncSettings();
        }
        break;
      case "release": modifiers.clear(); machine.release_input(); break;
      case "pause": machine.set_paused(m.paused); break;
      case "cycles": machine.set_cycles(m.value); break;
      case "refresh": machine.refresh_remote(m.drive); break;
      case "boxes": machine.set_box_drawing(m.enabled); break;
      case "page": machine.set_code_page(m.value); break;
      case "turbo": machine.set_fast_forward(m.enabled); break;
      case "lines": postMessage({ type: "snapshot", id: m.id, state: machine.text_lines() }); break;
      case "screenshot": {
        const state = machine.screenshot_png();
        postMessage({ type: "snapshot", id: m.id, state }, [state.buffer]);
        break;
      }
      case "text": if (!inSetup) machine.type_text(m.value); break;
      case "snapshot": {
        const state = fromUpper(machine.dir_entries(m.drive));
        postMessage({ type: "snapshot", id: m.id, state }, state.files.map(f => f.bytes.buffer));
        break;
      }
    }
  } catch (error) { fail(error); }
};
