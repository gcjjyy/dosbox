import { constants, promises as fs } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { PathEscapeError } from "./errors";

export const DOS_ROOT = process.env.DOS_ROOT
  ? path.resolve(process.env.DOS_ROOT)
  : path.join(os.homedir(), "dos");
export const IMPORT_STAGING_PREFIX = ".dosbox-import-";

export { PathEscapeError };

export function visibleName(name: string): boolean {
  return Boolean(name) && !name.startsWith(".") && !/[\\/:\x00-\x1f\x7f]/.test(name);
}

export function validatePath(relative: string): string[] {
  const parts = relative.split("/");
  if (relative.length > 4096 || parts.length > 256 || !parts.every(visibleName)) {
    throw new PathEscapeError(relative);
  }
  return parts;
}

export function resolveSafe(relPath: string): string {
  return path.join(DOS_ROOT, ...validatePath(relPath.replace(/\\/g, "/")));
}

// Pin each directory during traversal on Linux so a simultaneous rename or
// replacement with a symlink cannot redirect an in-flight read or save.
export async function withDirectory<T>(
  relative: string, create: boolean, task: (directory: string) => Promise<T>,
): Promise<T> {
  const parts = relative ? validatePath(relative) : [];
  let directory = DOS_ROOT;
  let handle: FileHandle | undefined;
  try {
    // Open the configured root first, including for top-level operations.
    for (const part of ["", ...parts]) {
      const next = part ? path.join(directory, part) : DOS_ROOT;
      if (part && create) {
        await fs.mkdir(next).catch((err) => {
          if (err.code !== "EEXIST") throw err;
        });
      }
      if (process.platform === "linux") {
        const parent = handle;
        handle = await fs.open(next, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        await parent?.close();
        directory = `/proc/self/fd/${handle.fd}`;
      } else {
        const stat = await fs.lstat(next);
        if (!stat.isDirectory()) throw new PathEscapeError(relative);
        directory = next;
      }
    }
    return await task(directory);
  } finally {
    await handle?.close();
  }
}

export async function withDosPath<T>(
  relative: string, createParents: boolean, task: (absolute: string) => Promise<T>,
): Promise<T> {
  const parts = validatePath(relative);
  const name = parts.pop()!;
  return withDirectory(parts.join("/"), createParents, (directory) => task(path.join(directory, name)));
}
