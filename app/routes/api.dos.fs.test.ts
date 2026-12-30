import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let temp: string;
let root: string;

beforeEach(async () => {
  temp = await fs.mkdtemp(path.join(os.tmpdir(), "dosbox-fs-"));
  root = path.join(temp, "drive");
  await fs.mkdir(path.join(root, "Game"), { recursive: true });
  await fs.writeFile(path.join(root, "AUTOEXEC.BAT"), "RUN");
  await fs.writeFile(path.join(root, "Game", "한글 Test.BIN"), "0123456789");
  await fs.writeFile(path.join(root, "Game", ".dosbox-uploaded"), "");
  await fs.mkdir(path.join(root, ".dosbox-import-hidden"));
  await fs.writeFile(path.join(temp, "private"), "hidden");
  await fs.symlink(temp, path.join(root, "LINK"));
  await fs.symlink(path.join(temp, "private"), path.join(root, "FILE.LNK"));
  vi.stubEnv("DOS_ROOT", root);
  vi.resetModules();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(temp, { recursive: true, force: true });
});

async function get(op: string, path = "", range?: string, version?: string) {
  const { loader } = await import("./api.dos.fs");
  const url = new URL("https://example.org/api/dos/fs");
  url.searchParams.set("op", op);
  url.searchParams.set("path", path);
  if (version) url.searchParams.set("version", version);
  const request = new Request(url, { headers: range ? { Range: range } : {} });
  return loader({ request } as Parameters<typeof loader>[0]);
}

describe("remote drive", () => {
  it("lists one directory with exact names and observes new files without a rebuild", async () => {
    const first = await get("list");
    expect(first.headers.get("Cache-Control")).toContain("no-store");
    expect(await first.json()).toEqual({
      entries: [
        { name: "AUTOEXEC.BAT", dir: false, size: 3, mtime: expect.any(Number), version: expect.any(String) },
        { name: "Game", dir: true, size: 0, mtime: expect.any(Number), version: expect.any(String) },
      ],
    });
    const file = await (await get("stat", "Game/한글 Test.BIN")).json();
    expect(file).toMatchObject({ name: "한글 Test.BIN", dir: false, size: 10 });
    expect(await (await get("list", "Game")).json()).toEqual({ entries: [file] });
    await fs.writeFile(path.join(root, "Game", "NEW.DAT"), "");
    expect((await (await get("list", "Game")).json()).entries).toHaveLength(2);
    expect(await (await get("read", "Game/NEW.DAT")).text()).toBe("");
  });

  it("reads a single byte range, an entire file and rejects mixing versions", async () => {
    const name = "Game/한글 Test.BIN";
    const { version } = await (await get("stat", name)).json();
    const response = await get("read", name, "bytes=2-4", version);
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 2-4/10");
    expect(response.headers.get("Content-Length")).toBe("3");
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.text()).toBe("234");
    expect(await (await get("read", name, "bytes=8-")).text()).toBe("89");
    expect(await (await get("read", name, "bytes=-3")).text()).toBe("789");
    expect(await (await get("read", name, "bytes=8-100")).text()).toBe("89");
    const full = await get("read", name);
    expect(full.status).toBe(200);
    expect(await full.text()).toBe("0123456789");
    await fs.writeFile(path.join(root, name), "changed");
    expect((await get("read", name, "bytes=0-4", version)).status).toBe(412);
  });

  it("supports sparse files with offsets over 4 GiB", async () => {
    const file = await fs.open(path.join(root, "LARGE.DAT"), "wx");
    const offset = 2 ** 32 + 7;
    try {
      await file.write(Buffer.from([7, 8]), 0, 2, offset);
    } finally {
      await file.close();
    }
    const response = await get("read", "LARGE.DAT", `bytes=${offset}-`);
    expect(response.status).toBe(206);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([7, 8]);
  });

  it.each(["bytes=1-2,3-4", "bytes=3-2", "bytes=10-12", "bytes=-0", "bad"])("rejects %s", async (range) => {
    const response = await get("read", "Game/한글 Test.BIN", range);
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */10");
  });

  it.each(["../private", "Game/../AUTOEXEC.BAT", "/AUTOEXEC.BAT", "Game//file", "a\\b", ".hidden", "Game/.dosbox-uploaded", "LINK/private", "FILE.LNK"])("blocks private paths %s", async (name) => {
    const response = await get("read", name);
    expect([400, 404]).toContain(response.status);
    expect(await response.text()).not.toContain(temp);
  });

  it("rejects symlinks on list and stat and unsupported operations", async () => {
    expect([400, 404]).toContain((await get("list", "LINK")).status);
    expect([400, 404]).toContain((await get("stat", "FILE.LNK")).status);
    expect((await get("write", "AUTOEXEC.BAT")).status).toBe(400);
    expect((await get("read", "Game")).status).toBe(404);
    expect((await get("stat", "missing")).status).toBe(404);
  });
});

it.runIf(process.platform === "linux")("rejects a symlink replacing the drive root", async () => {
  await fs.rename(root, path.join(temp, "old"));
  await fs.symlink(temp, root);
  expect((await get("list")).status).toBe(404);
  expect((await get("read", "private")).status).toBe(404);
});
