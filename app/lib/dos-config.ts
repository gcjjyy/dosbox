import { createHash } from "node:crypto";
import { DEFAULT_CYCLES } from "./cpu-cycles";

// Use the DOSBox-X subset supported by the DOSBox-R worker. The core runs
// C:\AUTOEXEC.BAT once after the remote drive is attached.
export const DOSBOX_CONF = [
  "[dosbox]",
  "memsize=16",
  "machine=svga_s3",
  "",
  "[cpu]",
  `cycles=fixed ${DEFAULT_CYCLES}`,
  "",
  "[dos]",
  "xms=true",
  "ems=true",
  "umb=true",
  "",
  "[sblaster]",
  "sbtype=sb16",
  "sbbase=220",
  "irq=7",
  "dma=1",
  "hdma=5",
  "oplmode=auto",
  "",
  "[autoexec]",
  "@cls",
  "",
].join("\n");

export function getDosboxConfEtag(): string {
  return `"${createHash("sha256").update(DOSBOX_CONF).digest("hex").slice(0, 32)}"`;
}

export function configVersionFromEtag(etag: string): string {
  return etag.trim().replace(/^W\//, "").replace(/^"|"$/g, "");
}
