import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PathEscapeError, withDirectory, withDosPath } from "./dos-paths";

export interface WriteEntry { path: string; bytes: Uint8Array; }
export interface ApplyResult {
  applied: string[];
  failed: { path: string; reason: string }[];
}

async function writeFile(entry: WriteEntry) {
  await withDosPath(entry.path, true, async (dest) => {
    const previous = await fs.lstat(dest).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (previous && !previous.isFile()) throw new PathEscapeError(entry.path);
    const tmp = path.join(path.dirname(dest), `.dosbox-tmp-${randomUUID()}`);
    try {
      await fs.writeFile(tmp, entry.bytes, { flag: "wx" });
      await fs.rename(tmp, dest);
    } finally {
      await fs.rm(tmp, { force: true });
    }
  });
}

async function deletePath(relative: string) {
  try {
    await withDosPath(relative, false, async (dest) => {
      const st = await fs.lstat(dest);
      if (st.isDirectory()) await fs.rmdir(dest);
      else if (st.isFile()) await fs.unlink(dest);
      else throw new PathEscapeError(relative);
    });
  } catch (err) {
    // Replaying the same overlay must not fail if a file is already gone.
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
}

export async function applyChanges(
  input: { writes: WriteEntry[]; deletes: string[]; directories?: string[] },
): Promise<ApplyResult> {
  const applied: string[] = [];
  const failed: { path: string; reason: string }[] = [];
  async function apply(relative: string, task: () => Promise<void>) {
    try {
      await task();
      applied.push(relative);
    } catch (err) {
      failed.push({ path: relative, reason: (err as NodeJS.ErrnoException).code ?? "write_failed" });
    }
  }

  for (const dir of input.directories ?? []) {
    await apply(dir, () => withDirectory(dir, true, async () => {}));
  }
  for (const file of input.writes) {
    await apply(file.path, () => writeFile(file));
  }
  // Renames arrive as unpaired writes and deletes. If a destination
  // failed, retain every source so the overlay can be retried safely.
  if (failed.length) {
    for (const path of input.deletes) {
      failed.push({ path, reason: "delete_skipped_after_write_failure" });
    }
    return { applied, failed };
  }
  // Remove children first. Only explicitly deleted, empty folders can disappear.
  for (const name of [...input.deletes].sort((a, b) => b.length - a.length)) {
    await apply(name, () => deletePath(name));
  }
  return { applied, failed };
}
