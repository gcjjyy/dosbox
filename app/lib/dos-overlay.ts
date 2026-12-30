import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Overlay } from "../vendor/dosbox-r/index.js";

const MANIFEST = ".dosbox-r.json";
const maxExpanded = 256 * 1024 * 1024;

function validPath(path: unknown): path is string {
  return typeof path === "string" && path.split("/").every(
    (part) => !!part && !part.startsWith(".") && !/[\\:\x00\r\n]/.test(part),
  );
}

// The ZIP contains only the writable layer. Pre-DOSBox-R saves contain
// files alone, without a deletion/empty-directory manifest.
export function readOverlay(bytes?: Uint8Array | null): Overlay {
  const overlay: Overlay = { files: [], deleted: [], directories: [] };
  if (!bytes) return overlay;
  let expanded = 0;
  const modified = new Map<string, number>();
  const data = unzipSync(bytes, {
    filter(entry) {
      expanded += entry.originalSize;
      if (expanded > maxExpanded) throw new Error("저장 데이터 크기 초과");
      return !entry.name.endsWith("/");
    },
  });
  for (const [name, contents] of Object.entries(data)) {
    const path = name.replaceAll("\\", "/");
    if (path === MANIFEST) {
      const { deleted, directories, timestamps = {} } = JSON.parse(strFromU8(contents));
      if (!Array.isArray(deleted) || !Array.isArray(directories) ||
          !deleted.every(validPath) || !directories.every(validPath)) throw new Error("잘못된 저장 목록");
      Object.assign(overlay, { deleted, directories });
      for (const [name, ms] of Object.entries(timestamps)) {
        if (validPath(name) && typeof ms === "number" && Number.isSafeInteger(ms) && ms >= 0) {
          modified.set(name, ms);
        }
      }
    } else if (validPath(path)) {
      overlay.files.push({ path, bytes: contents });
    } else throw new Error("저장 데이터에 잘못된 경로가 있습니다.");
  }
  for (const file of overlay.files) {
    const mtime = modified.get(file.path);
    if (mtime !== undefined) file.mtime = mtime;
  }
  return overlay;
}

export function writeOverlay({ files, deleted, directories }: Overlay): Uint8Array | null {
  if (!files.length && !directories.length && !deleted.length) return null;
  const zip: Record<string, Uint8Array> = Object.create(null);
  const timestamps: Record<string, number> = Object.create(null);
  if (!deleted.every(validPath) || !directories.every(validPath)) throw new Error("잘못된 경로");
  for (const { path, bytes, mtime } of files) {
    if (!validPath(path)) throw new Error("잘못된 경로");
    zip[path] = bytes;
    if (mtime !== undefined) timestamps[path] = Math.trunc(mtime);
  }
  if (deleted.length || directories.length || Object.keys(timestamps).length) {
    zip[MANIFEST] = strToU8(JSON.stringify({ deleted, directories, timestamps }));
  }
  // Never replace an existing save with one the next boot cannot restore.
  const expanded = Object.values(zip).reduce((sum, bytes) => sum + bytes.length, 0);
  if (expanded > maxExpanded) throw new Error("저장 데이터 크기 초과");
  return zipSync(zip);
}
