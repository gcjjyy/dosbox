import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const origin = "https://dosbox.example";
let temp: string;
let root: string;
beforeEach(async () => {
  temp = await fs.mkdtemp(path.join(os.tmpdir(), "dosbox-save-"));
  root = path.join(temp, "dos");
  await fs.mkdir(path.join(root, "GAME"), { recursive: true });
  await fs.writeFile(path.join(root, "GAME", "LEVEL.SAV"), "old");
  vi.stubEnv("DOS_ROOT", root);
  vi.stubEnv("DOSBOX_PUBLIC_ORIGIN", origin);
  vi.stubEnv("SESSION_SECRET", "save-session-secret-must-be-at-least-32-characters");
  vi.resetModules();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(temp, { recursive: true, force: true });
});

async function save(bytes: Uint8Array, admin = true, requestOrigin = origin) {
  const { action } = await import("./api.save");
  const { getSession, commitSession } = await import("../lib/auth.server");
  const url = new URL("/api/save", origin);
  const headers = new Headers({ Origin: requestOrigin, "Content-Type": "application/octet-stream" });
  if (admin) {
    const session = await getSession(new Request(url));
    session.set("isAdmin", true);
    headers.set("Cookie", (await commitSession(session)).split(";")[0]!);
  }
  const request = new Request(url, { method: "POST", headers, body: new Uint8Array(bytes) });
  return action({ request } as Parameters<typeof action>[0]);
}

function manifest(deleted: string[], directories: string[] = []) {
  return strToU8(JSON.stringify({ deleted, directories }));
}

describe("admin overlay save", () => {
  it("rejects destructive case-only renames before any write", async () => {
    const response = await save(zipSync({
      "GAME/Level.sav": strToU8("new"),
      ".dosbox-r.json": manifest(["GAME/LEVEL.SAV"]),
    }));
    expect(response.status).toBe(400);
    expect(await fs.readFile(path.join(root, "GAME", "LEVEL.SAV"), "utf8")).toBe("old");
  });
  it("applies files, deletes and empty directories without publishing the manifest", async () => {
    const response = await save(zipSync({
      "NEW/A.SAV": strToU8("new"),
      ".dosbox-r.json": manifest(["GAME", "GAME/LEVEL.SAV"], ["EMPTY"]),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ failed: [] });
    expect(await fs.readdir(root)).toEqual(["EMPTY", "NEW"]);
    expect(await fs.readFile(path.join(root, "NEW", "A.SAV"), "utf8")).toBe("new");
  });

  it("keeps old save ZIPs working and requires the same-origin admin session", async () => {
    const oldStyle = zipSync({ "GAME/LEVEL.SAV": strToU8("updated") });
    expect((await save(oldStyle, false)).status).toBe(401);
    expect((await save(oldStyle, true, "https://other.example")).status).toBe(400);
    expect(await fs.readFile(path.join(root, "GAME", "LEVEL.SAV"), "utf8")).toBe("old");
    expect(await (await save(oldStyle)).json()).toEqual({ applied: ["GAME/LEVEL.SAV"], failed: [] });
    expect(await fs.readFile(path.join(root, "GAME", "LEVEL.SAV"), "utf8")).toBe("updated");
  });

  it("never follows symlinks or recursively deletes nonempty directories", async () => {
    await fs.writeFile(path.join(temp, "secret"), "safe");
    await fs.symlink(temp, path.join(root, "LINK"));
    const response = await save(zipSync({
      "LINK/file": strToU8("no"),
      ".dosbox-r.json": manifest(["GAME", "LINK/secret"], ["LINK/EMPTY"]),
    }));
    const result = await response.json();
    expect(result.applied).toEqual([]);
    expect(result.failed).toHaveLength(4);
    expect(await fs.readdir(temp)).toEqual(["dos", "secret"]);
    expect(await fs.readFile(path.join(root, "GAME", "LEVEL.SAV"), "utf8")).toBe("old");
  });

  it.each([
    strToU8("invalid"),
    strToU8("{}"),
    manifest(["../secret"]),
    manifest([".hidden"]),
    manifest(["GAME/../GAME/LEVEL.SAV"]),
    manifest([], [""]),
  ])("rejects an invalid manifest before changing the drive", async (data) => {
    const response = await save(zipSync({
      "GAME/LEVEL.SAV": strToU8("new"),
      ".dosbox-r.json": data,
    }));
    expect(response.status).toBe(400);
    expect(await fs.readFile(path.join(root, "GAME", "LEVEL.SAV"), "utf8")).toBe("old");
  });
});

it.runIf(process.platform === "linux")("rejects a symlink replacing the write root", async () => {
  await fs.rename(root, path.join(temp, "old"));
  await fs.symlink(temp, root);
  const result = await (await save(zipSync({ "NEW": strToU8("no") }))).json();
  expect(result.applied).toEqual([]);
  expect(result.failed).toHaveLength(1);
  expect(await fs.readdir(temp)).toEqual(["dos", "old"]);
});
