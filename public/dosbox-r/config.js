// DOSBox-X 2026.12.01 options that have equivalents in the web core.
// Keep native options available for settings with no DOSBox-X counterpart.
const soundSections = new Set(["sound", "sblaster", "emu8k", "gus", "speaker", "midi"]);
const sections = new Set([
  "emulator", "autoexec", "dosbox", "cpu", "dos", "config", "mixer",
  "joystick", "render", "sdl", "ttf", ...soundSections,
]);
const bool = /^(true|on|yes|1|false|off|no|0)$/;
const enabled = /^(true|on|yes|1)$/;
const mixerChannel = /^(master|speaker|sb|fm|gus|midi|cdaudio|disknoise|lptdac|tandy|awe32|monitor|modem)$/;
const supported = new Map([
  ["dosbox.machine", /^(svga|svga_s3|svga_s3virge|svga_s3virgevx|svga_et4000|vga|ega|cga|pcjr|tandy|hercules)$/],
  ["cpu.core", /^(auto|normal)$/],
  ["cpu.cputype", /^(386|486|pentium|pentium_mmx|pentium_pro|pentium_ii|pentium_iii)$/],
  ["dos.ems", bool],
  ["dos.umb", bool],
  ["dos.ansi.sys", bool],
  ["dos.ver", /^[2-9](\.\d{1,2})?$/],
  ["dos.keyboardlayout", /^[a-z][a-z0-9-]*$/],
  ["sblaster.sbtype", /^(sb2|sbpro1|sbpro2|sb16|sb16vibra|awe32|gb|none)$/],
  ["sblaster.sbbase", /^(0x)?2[1-8]0$/],
  ["sblaster.irq", /^(2|3|5|7|9|10|11|12|15)$/],
  ["sblaster.dma", /^[013]$/],
  ["sblaster.hdma", /^[567]$/],
  ["sblaster.oplmode", /^(auto|opl2|opl3|dualopl2)$/],
  ["sblaster.cms", bool],
  ["emu8k.memsize", /^(0|512|1024|2048|4096|8192|12288|16384|28672)$/],
  ["gus.gus", bool],
  ["gus.gusbase", /^(0x)?2[12456]0$/],
  ["gus.gusirq", /^(2|3|5|7|11|12|15)$/],
  ["gus.gusdma", /^[13567]$/],
  ["speaker.tandy", /^(auto|on|off)$/],
  ["speaker.pcspeaker clock gate enable at startup", bool],
  ["midi.mididevice", /^(auto|none)$/],
  ["joystick.joysticktype", /^(auto|2axis|4axis|none|mouse)$/],
  ["joystick.deadzone", /^([0-9]|[1-8][0-9]|90)\s*%?$/],
]);
const renamed = new Map([
  ["cpu.cputype", "cpu"],
  ["dos.ansi.sys", "ansi_sys"],
  ["dos.ver", "dos_version"],
  ["dos.keyboardlayout", "keyboard_layout"],
  ["sblaster.oplmode", "opl"],
  ["emu8k.memsize", "awe32ram"],
  ["speaker.pcspeaker clock gate enable at startup", "pit2_gate_at_start"],
  ["midi.mididevice", "midisynth"],
]);

// The SDK attaches C: before Machine.boot(), which automatically queues
// C:\AUTOEXEC.BAT after [autoexec]. Only remove recognizable bootstrap lines.
const mountC = /^@?\s*(?:img)?mount\s+c:?(?:\s|$)/i;
const bootC = /^@?\s*(?:if\s+exist\s+"?(?:c:)?[\\/]?autoexec\.bat"?\s+)?(?:call\s+)?"?(?:c:)?[\\/]?autoexec\.bat"?$/i;

export function translateConfig(text = "") {
  const warnings = [];
  const emulator = new Map();
  const sound = new Map();
  const mixer = new Map();
  const joystick = new Map();
  const gameport = {};
  let calibrate = false, mappedStick;
  const native = new Map([["emulator", emulator], ["sound", sound], ["mixer", mixer], ["joystick", joystick]]);
  const environment = new Map();
  const autoexec = [];
  const browser = {};
  let section = "";
  let correctAspect, ratio = "4:3", monoCga = false, palette;

  for (const [i, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim();
    if (!line || /^[#;]/.test(line)) continue;
    const warn = message => warnings.push(`Line ${i + 1} [${section}] ${message}`);
    const header = /^\[([^\]]+)\]\s*(?:[#;].*)?$/.exec(line);
    if (header) {
      section = header[1].trim().toLowerCase();
      if (!sections.has(section)) warn("unsupported section, skipped");
      continue;
    }
    if (section === "autoexec") {
      if (mountC.test(line)) warn("skipped C: mount, the SDK supplies this drive");
      else if (bootC.test(line)) warn("skipped duplicate AUTOEXEC.BAT startup");
      else autoexec.push(line);
      continue;
    }
    if (section && !sections.has(section)) continue;
    if (section === "config" && /^rem(?:\s|=|$)/i.test(line)) continue;
    const eq = line.indexOf("=");
    if (!section || eq < 1) {
      warn("expected a setting under a section");
      continue;
    }
    const key = line.slice(0, eq).trim().toLowerCase();
    const rawValue = line.slice(eq + 1).trim();
    const target = native.get(section) ?? (soundSections.has(section) ? sound : emulator);
    if (section === "emulator" || section === "sound") {
      if (section === "emulator" && key === "aspect") correctAspect = undefined;
      if (section === "emulator" && key === "machine") monoCga = false;
      if (section === "emulator" && key === "monochrome") palette = undefined;
      target.set(key, rawValue);
      continue;
    }

    const id = section + "." + key;
    let value = rawValue.toLowerCase();
    if (section === "config") {
      // DOSBox-X emits empty placeholders for unused CONFIG.SYS entries.
      if (!value) continue;
      const variable = /^set\s+([a-z_][a-z0-9_]*)$/.exec(key);
      if (variable) {
        environment.set(variable[1].toUpperCase(), rawValue);
        continue;
      }
    }
    if (section === "joystick") {
      if (key === "joysticktype") {
        const mapped = ["4axis_2", "fcs", "ch"].includes(value);
        if (mapped || supported.get(id).test(value)) {
          mappedStick = mapped ? value : undefined;
          joystick.set(key, mapped ? "4axis" : value);
          continue;
        }
      }
      if (["autofire", "swap34", "buttonwrap"].includes(key) && bool.test(value)) {
        gameport[key] = enabled.test(value);
        continue;
      }
      if (/^joy[12]axis[0-3]$/.test(key) && /^[0-3]$/.test(value)) {
        gameport[key] = Number(value);
        continue;
      }
      if (/^joy(?:1(?:deadzone|response)[12]|2(?:deadzone|response)1)$/.test(key)
          && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) && Number.isFinite(Number(value))
          && (key.includes("deadzone") ? +value <= 0.99 : +value > 0)) {
        gameport[key] = Number(value);
        calibrate = true;
        continue;
      }
    }
    if (section === "mixer" && mixerChannel.test(key) && /^\d+$/.test(value) && +value <= 200) {
      mixer.set(key, value);
      continue;
    }
    switch (id) {
      case "mixer.prebuffer":
        if (/^\d+$/.test(value) && +value <= 100) {
          browser.prebuffer = Number(value);
          continue;
        }
        break;
      case "mixer.swapstereo":
        if (bool.test(value)) {
          browser.swapStereo = enabled.test(value);
          continue;
        }
        break;
      case "render.frameskip":
        if (/^\d+$/.test(value) && +value <= 10) {
          browser.frameSkip = Number(value);
          continue;
        }
        break;
      case "render.aspect":
        if (bool.test(value)) {
          correctAspect = enabled.test(value);
          continue;
        }
        break;
      case "render.aspect_ratio":
        if (["0:0", "4:3", "5:4", "16:10", "16:9", "-1:-1"].includes(value)) {
          ratio = value === "0:0" ? "4:3" : value === "-1:-1" ? "none" : value;
          continue;
        }
        break;
      case "render.monochrome_pal":
        if (/^(green|white|amber|gray)$/.test(value)) {
          if (value === "gray") warn("using white phosphor for gray");
          palette = value === "gray" ? "white" : value;
          continue;
        }
        break;
      case "sdl.sensitivity": {
        // The core has one multiplier for relative motion in both axes.
        const pair = /^(\d+)(?:\s*,\s*(\d+))?$/.exec(value);
        if (pair && +pair[1] >= 10 && +pair[1] <= 1000 && (!pair[2] || +pair[1] === +pair[2])) {
          emulator.set("mouse_sensitivity", String(Number(pair[1]) / 100));
          continue;
        }
        break;
      }
      case "ttf.autoboxdraw":
      case "dos.autoboxdraw":
        if (bool.test(value)) {
          browser.autoBoxDraw = enabled.test(value);
          continue;
        }
        break;
      case "config.dos": {
        const flags = value.split(/\s*,\s*/);
        if (flags.every(f => /^(high|low|umb|noumb)$/.test(f))) {
          for (const flag of flags) {
            if (flag.endsWith("umb")) emulator.set("umb", String(flag === "umb"));
            else emulator.set("dos_high", String(flag === "high"));
          }
          continue;
        }
        break;
      }
      case "cpu.cycles": {
        const speed = /^(?:(fixed|auto)\s+)?(\d+)$/.exec(value);
        if (value === "auto" || value === "max") {
          emulator.set("cycles", value);
          continue;
        }
        if (speed && +speed[2] >= 100 && +speed[2] <= 2_000_000) {
          emulator.set("cycles", (speed[1] === "auto" ? "auto " : "") + speed[2]);
          continue;
        }
        break;
      }
      case "cpu.fpu":
        if (enabled.test(value)) {
          emulator.set("fpu", "exact");
          continue;
        }
        break;
      case "dosbox.memsize":
        if (/^\d+$/.test(value) && +value >= 2 && +value <= 512) {
          emulator.set("memsize", value);
          continue;
        }
        break;
      case "dosbox.machine":
        if (value === "cga_mono") {
          monoCga = true;
          emulator.set("machine", "cga");
          continue;
        }
        if (value === "vgaonly") value = "vga";
        if (value === "svga_s3trio64") value = "svga_s3";
        if (supported.get(id).test(value)) monoCga = false;
        break;
      case "cpu.cputype":
        if (value === "auto") value = "486";
        if (value === "ppro_slow") value = "pentium_pro";
        if (/^(386_prefetch|486old|486(old)?_prefetch)$/.test(value)) {
          warn("CPU model approximated without the DOSBox-X prefetch or early 486 behavior");
          value = value.slice(0, 3);
        }
        break;
      case "cpu.core":
        if (/^(dynamic(_x86|_nodhfpu|_rec)?|simple|full)$/.test(value)) {
          warn(`core=${value} uses the normal interpreter in WASM`);
          value = "normal";
        }
        break;
      case "dos.xms":
        if (enabled.test(value)) continue; // Always enabled.
        break;
      case "dos.codepage":
        // The WASM binding applies this separately before DOS boots.
        if (value === "437" || value === "949") {
          browser.codePage = Number(value);
          continue;
        }
        break;
      case "dos.ems":
        if (value === "emm386" || value === "emsboard") {
          warn("using built-in EMS without the requested memory manager");
          value = "true";
        }
        break;
      case "dos.keyboardlayout":
        if (value === "none") value = "us";
        break;
      case "dos.ver":
        if (!value) continue;
        if (value === "auto") value = "5.00";
        break;
      case "sblaster.sbtype":
        if (/^sb2\.0(1)?$/.test(value)) {
          warn("using the core's SB 2.0 model");
          value = "sb2";
        }
        break;
      case "gus.ultradir":
        if (value) {
          sound.set("ultradir", rawValue);
          continue;
        }
        break;
      case "speaker.tandy":
        if (bool.test(value)) value = enabled.test(value) ? "on" : "off";
        break;
      case "speaker.disney":
        if (bool.test(value)) {
          sound.set("lpt_dac", enabled.test(value) ? "disney" : "none");
          continue;
        }
        break;
      case "speaker.pcspeaker":
      case "mixer.nosound":
        if (bool.test(value)) {
          const on = enabled.test(value);
          if (key === "nosound") mixer.set("master", on ? "0" : "100");
          else mixer.set("speaker", on ? "100" : "0");
          continue;
        }
        break;
      case "midi.mididevice":
        if (value === "default") value = "auto";
        break;
    }
    if (supported.get(id)?.test(value)) target.set(renamed.get(id) ?? key, value);
    else warn(`unsupported ${key}=${rawValue}, skipped`);
  }

  // The default DOSBox-X file sets monochrome_pal even on color machines.
  if (monoCga || emulator.get("machine")?.toLowerCase() === "hercules") {
    if (palette) emulator.set("monochrome", palette);
    else if (monoCga && !emulator.has("monochrome")) emulator.set("monochrome", "green");
  }
  if (correctAspect !== undefined) emulator.set("aspect", correctAspect ? ratio : "none");
  if (emulator.has("aspect")) browser.applyAspect = true;
  if (emulator.has("filter")) browser.applyFilter = true;

  if (calibrate || mappedStick === "fcs") {
    // Apply the stick curve exactly once, before handing axes to DOS.
    gameport.deadzone = parseInt(joystick.get("deadzone") ?? "10", 10);
    joystick.set("deadzone", "0");
  }
  if (mappedStick || Object.keys(gameport).length) {
    gameport.joysticktype = mappedStick ?? joystick.get("joysticktype") ?? "auto";
    browser.gameport = gameport;
  }

  const lines = [];
  for (const [name, settings] of native) {
    if (settings.size) lines.push(`[${name}]`);
    for (const [key, value] of settings) lines.push(`${key}=${value}`);
  }
  if (environment.size || autoexec.length) {
    lines.push("[autoexec]");
    for (const [name, value] of environment) lines.push("SET " + name + "=" + value);
    lines.push(...autoexec);
  }
  return { config: lines.length ? lines.join("\n") + "\n" : "", warnings, ...browser };
}
