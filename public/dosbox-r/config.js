// DOSBox-X 2026.12.01 options that have equivalents in the web core.
// Keep native options available for settings with no DOSBox-X counterpart.
const sections = new Set(["emulator", "sound", "autoexec", "dosbox", "cpu", "sblaster", "dos"]);
const bool = /^(true|on|yes|1|false|off|no|0)$/;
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
]);
const renamed = new Map([
  ["cpu.cputype", "cpu"],
  ["dos.ansi.sys", "ansi_sys"],
  ["dos.ver", "dos_version"],
  ["dos.keyboardlayout", "keyboard_layout"],
  ["sblaster.oplmode", "opl"],
]);

// The SDK attaches C: before Machine.boot(), which automatically queues
// C:\AUTOEXEC.BAT after [autoexec]. Only remove recognizable bootstrap lines.
const mountC = /^@?\s*(?:img)?mount\s+c:?(?:\s|$)/i;
const bootC = /^@?\s*(?:if\s+exist\s+"?(?:c:)?[\\/]?autoexec\.bat"?\s+)?(?:call\s+)?"?(?:c:)?[\\/]?autoexec\.bat"?$/i;

export function translateConfig(text = "") {
  const warnings = [];
  const emulator = new Map();
  const sound = new Map();
  const autoexec = [];
  let section = "";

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
    const eq = line.indexOf("=");
    if (!section || eq < 1) {
      warn("expected a setting under a section");
      continue;
    }
    const key = line.slice(0, eq).trim().toLowerCase();
    const rawValue = line.slice(eq + 1).trim();
    const target = section === "sound" || section === "sblaster" ? sound : emulator;
    if (section === "emulator" || section === "sound") {
      target.set(key, rawValue);
      continue;
    }

    const id = section + "." + key;
    let value = rawValue.toLowerCase();
    switch (id) {
      case "cpu.cycles":
        value = value.replace(/^fixed\s+(?=\d)/, "");
        if (/^\d+$/.test(value) && +value >= 100 && +value <= 2_000_000 ||
            value === "auto" || value === "max") {
          emulator.set("cycles", value);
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
        if (value === "vgaonly") value = "vga";
        if (value === "svga_s3trio64") value = "svga_s3";
        break;
      case "cpu.cputype":
        if (value === "auto") value = "486";
        if (value === "ppro_slow") value = "pentium_pro";
        break;
      case "cpu.core":
        if (/^(dynamic(_x86|_nodhfpu|_rec)?|simple|full)$/.test(value)) {
          warn(`core=${value} uses the normal interpreter in WASM`);
          value = "normal";
        }
        break;
      case "dos.xms":
        if (/^(true|on|yes|1)$/.test(value)) continue; // Always enabled.
        break;
      case "dos.keyboardlayout":
        if (value === "none") value = "us";
        break;
      case "dos.ver":
        if (!value) continue;
        break;
    }
    if (supported.get(id)?.test(value)) target.set(renamed.get(id) ?? key, value);
    else warn(`unsupported ${key}=${rawValue}, skipped`);
  }

  const lines = [];
  for (const [name, settings] of [["emulator", emulator], ["sound", sound]]) {
    if (settings.size) lines.push(`[${name}]`);
    for (const [key, value] of settings) lines.push(`${key}=${value}`);
  }
  if (autoexec.length) lines.push("[autoexec]", ...autoexec);
  return { config: lines.length ? lines.join("\n") + "\n" : "", warnings };
}
