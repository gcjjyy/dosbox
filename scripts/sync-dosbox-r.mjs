// Run after building the SDK. The web service deploys independently afterwards.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const src = resolve(process.argv[2] ?? "../dosbox-r/dist");
const root = resolve("public/dosbox-r");
const sdk = resolve("app/vendor/dosbox-r");
const names = [
  "index.js", "index.d.ts", "controls.js", "worker.js", "audio-processor.js", "gameport.js", "overlay.js", "config.js", "media.js", "imz.js",
  "rust_dos_web.js", "rust_dos_web_bg.wasm", "LICENSE", "THIRD-PARTY-NOTICES",
  "SOURCE.txt", "dosbox-r-core-source.tar.gz",
];
const files = await Promise.all(names.map(name => readFile(resolve(src, name))));
const hash = createHash("sha256");
files.forEach(file => hash.update(file));
const id = hash.digest("hex").slice(0, 16);
await mkdir(sdk, { recursive: true });
await mkdir(root, { recursive: true });
for (let i = 0; i < files.length; i++) {
  const name = names[i];
  const to = name.startsWith("index.") || name === "controls.js" ? sdk : root;
  await writeFile(name === "audio-processor.js"
    ? resolve("public/dos-audio-processor.js")
    : resolve(to, name), files[i]);
}
await writeFile(resolve(sdk, "version.ts"), 'export const engineId = "' + id + '";\n');
console.log("DOSBox-R engine", id);
