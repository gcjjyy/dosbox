import { describe, it, expect, beforeAll } from "vitest";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";

let TMP: string;
beforeAll(async () => {
  TMP = await fs.mkdtemp(path.join(os.tmpdir(), "dosbox-paths-"));
  process.env.DOS_ROOT = TMP;
});

const importFresh = async () => {
  const mod = await import("./dos-paths");
  return mod;
};

describe("resolveSafe", () => {
  it("accepts a simple relative path", async () => {
    const { resolveSafe, DOS_ROOT } = await importFresh();
    expect(resolveSafe("FOO.TXT")).toBe(path.join(DOS_ROOT, "FOO.TXT"));
  });

  it("normalizes DOS-style backslashes", async () => {
    const { resolveSafe, DOS_ROOT } = await importFresh();
    expect(resolveSafe("BANGJA\\A.SAV")).toBe(path.join(DOS_ROOT, "BANGJA", "A.SAV"));
  });

  it("rejects ../ escape", async () => {
    const { resolveSafe, PathEscapeError } = await importFresh();
    expect(() => resolveSafe("../etc/passwd")).toThrow(PathEscapeError);
  });

  it("rejects absolute path", async () => {
    const { resolveSafe, PathEscapeError } = await importFresh();
    expect(() => resolveSafe("/etc/passwd")).toThrow(PathEscapeError);
  });

  it("rejects NUL byte", async () => {
    const { resolveSafe, PathEscapeError } = await importFresh();
    expect(() => resolveSafe("FOO\x00.TXT")).toThrow(PathEscapeError);
  });

  it("rejects empty component (e.g. //, trailing /)", async () => {
    const { resolveSafe, PathEscapeError } = await importFresh();
    expect(() => resolveSafe("FOO//BAR")).toThrow(PathEscapeError);
  });
});

it.runIf(process.platform === "linux")("pins an in-flight parent and refuses replacement symlinks", async () => {
  const { withDosPath, DOS_ROOT } = await importFresh();
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "dosbox-target-"));
  const original = path.join(DOS_ROOT, "GAME");
  const moved = path.join(DOS_ROOT, "MOVED");
  await fs.mkdir(original);
  try {
    await fs.writeFile(path.join(original, "LEVEL"), "inside");
    await fs.writeFile(path.join(outside, "LEVEL"), "outside");
    await withDosPath("GAME/LEVEL", false, async (file) => {
      await fs.rename(original, moved);
      await fs.symlink(outside, original);
      expect(await fs.readFile(file, "utf8")).toBe("inside");
      await fs.writeFile(file, "updated");
    });
    await expect(withDosPath("GAME/LEVEL", true, (file) => fs.readFile(file))).rejects.toThrow();
    expect(await fs.readFile(path.join(outside, "LEVEL"), "utf8")).toBe("outside");
    expect(await fs.readFile(path.join(moved, "LEVEL"), "utf8")).toBe("updated");
  } finally {
    await fs.rm(original, { force: true });
    await fs.rm(moved, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});
