import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const origin = "https://dosbox.example";
let tempDir: string;
let dosRoot: string;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "dosbox-import-test-"));
  dosRoot = path.join(tempDir, "dos");
  await fs.mkdir(dosRoot);
  await fs.writeFile(path.join(dosRoot, "BASE.TXT"), "base");
  vi.stubEnv("DOS_ROOT", dosRoot);
  vi.stubEnv("DOSBOX_CACHE_DIR", path.join(tempDir, "cache"));
  vi.stubEnv("DOSBOX_PUBLIC_ORIGIN", origin);
  vi.stubEnv("SESSION_SECRET", "import-test-secret-at-least-32-characters");
  vi.stubEnv("PUBLIC_BASE_URL", "");
  vi.resetModules();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(tempDir, { recursive: true, force: true });
});

async function makeRequest(method: string, query: URLSearchParams, authenticated = true, requestOrigin = origin, bytes?: Uint8Array) {
  const { getSession, commitSession } = await import("../lib/auth.server");
  const url = new URL(`/api/import?${query}`, origin);
  const headers = new Headers({ Origin: requestOrigin, "Content-Type": "application/zip" });
  if (authenticated) {
    const session = await getSession(new Request(url));
    session.set("isAdmin", true);
    headers.set("Cookie", (await commitSession(session)).split(";")[0]!);
  }
  return new Request(url, { method, headers, body: bytes && new Uint8Array(bytes) });
}

async function upload(folder: string, bytes: Uint8Array, authenticated = true, requestOrigin = origin, replace = false) {
  const { action } = await import("./api.import");
  const query = new URLSearchParams({ folder });
  if (replace) query.set("replace", "1");
  const request = await makeRequest("POST", query, authenticated, requestOrigin, bytes);
  return action({ request } as Parameters<typeof action>[0]);
}

const gameZip = () => zipSync({ "RUN.BAT": strToU8("game"), "DATA/GAME.TXT": strToU8("new game") });

describe("admin ZIP import", () => {
  it("publishes a ZIP as a permanent folder and updates the public bundle", async () => {
    const { getBundleEtag } = await import("../lib/bundle");
    const previous = await getBundleEtag();

    const response = await upload("newgame", gameZip());

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ folder: "NEWGAME", files: 2 });
    expect(await fs.readFile(path.join(dosRoot, "NEWGAME", "DATA", "GAME.TXT"), "utf8")).toBe("new game");
    expect(await getBundleEtag()).not.toBe(previous);
    const bundle = unzipSync(await fs.readFile(path.join(tempDir, "cache", "bundle.zip")));
    expect(bundle["NEWGAME/DATA/GAME.TXT"]).toEqual(strToU8("new game"));
    expect(bundle["BASE.TXT"]).toEqual(strToU8("base"));
    expect(Object.keys(bundle).some((entry) => entry.includes(".dosbox-import-"))).toBe(false);
  });

  it("removes one outer ZIP folder while preserving its internal subfolders", async () => {
    const archive = zipSync({
      "OUTER/RUN.BAT": strToU8("game"),
      "OUTER/DATA/LEVEL.TXT": strToU8("level"),
      ".DS_Store": strToU8("metadata"),
    });

    expect((await upload("NEWGAME", archive)).status).toBe(201);
    expect(await fs.readFile(path.join(dosRoot, "NEWGAME", "RUN.BAT"), "utf8")).toBe("game");
    expect(await fs.readFile(path.join(dosRoot, "NEWGAME", "DATA", "LEVEL.TXT"), "utf8")).toBe("level");
    expect((await fs.readdir(path.join(dosRoot, "NEWGAME"))).filter((entry) => !entry.startsWith("."))).toEqual(["DATA", "RUN.BAT"]);
  });

  it("preserves an existing DOS folder when the name matches case-insensitively", async () => {
    await fs.mkdir(path.join(dosRoot, "NewGame"));
    await fs.writeFile(path.join(dosRoot, "NewGame", "OLD.TXT"), "existing");
    expect((await upload("NEWGAME", gameZip())).status).toBe(409);
    expect(await fs.readdir(dosRoot)).toEqual(["BASE.TXT", "NewGame"]);
    expect(await fs.readFile(path.join(dosRoot, "NewGame", "OLD.TXT"), "utf8")).toBe("existing");
  });

  it.each([
    ["../BAD", gameZip()],
    ["NEWGAME", zipSync({ "VALID.TXT": strToU8("ok"), "../OUT.TXT": strToU8("bad") })],
    ["NEWGAME", strToU8("invalid ZIP")],
  ])("rejects unsafe or invalid imports without publishing files (%s)", async (folder, archive) => {
    expect((await upload(folder, archive)).status).toBe(400);
    expect(await fs.readdir(dosRoot)).toEqual(["BASE.TXT"]);
  });

  it("leaves the folder available for retry when publishing the bundle fails", async () => {
    await fs.writeFile(path.join(tempDir, "cache"), "not a directory");
    const response = await upload("NEWGAME", gameZip());
    expect(response.status).toBe(500);
    expect(await fs.readdir(dosRoot)).toEqual(["BASE.TXT"]);
  });

  it("requires an admin session and the configured origin", async () => {
    expect((await upload("NEWGAME", gameZip(), false)).status).toBe(401);
    expect((await upload("NEWGAME", gameZip(), true, "https://other.example")).status).toBe(400);
    expect(await fs.readdir(dosRoot)).toEqual(["BASE.TXT"]);
  });

  it("requires explicit replacement and uses the new ZIP as the complete folder contents", async () => {
    expect((await upload("NEWGAME", gameZip())).status).toBe(201);
    const replacement = zipSync({ "RUN.BAT": strToU8("updated") });
    const duplicate = await upload("newgame", replacement);
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ error: "folder_exists" });
    expect((await upload("newgame", replacement, true, origin, true)).status).toBe(201);
    const bundle = unzipSync(await fs.readFile(path.join(tempDir, "cache", "bundle.zip")));
    expect(bundle["NEWGAME/RUN.BAT"]).toEqual(strToU8("updated"));
    expect(bundle["NEWGAME/DATA/GAME.TXT"]).toBeUndefined();
    expect(bundle["NEWGAME/.dosbox-uploaded"]).toBeUndefined();
  });

  it("keeps the previous folder when rebuilding after an update fails", async () => {
    expect((await upload("NEWGAME", gameZip())).status).toBe(201);
    const brokenCache = path.join(tempDir, "broken-cache");
    await fs.writeFile(brokenCache, "not a directory");
    vi.stubEnv("DOSBOX_CACHE_DIR", brokenCache);
    const replacement = zipSync({ "RUN.BAT": strToU8("updated") });
    expect((await upload("NEWGAME", replacement, true, origin, true)).status).toBe(500);
    expect(await fs.readFile(path.join(dosRoot, "NEWGAME", "RUN.BAT"), "utf8")).toBe("game");
  });

  it("lists and deletes existing DOS folders for admins, including folders created outside ZIP registration", async () => {
    const { action, loader } = await import("./api.import");
    const existingFolder = "기존 DOS 프로그램";
    await fs.mkdir(path.join(dosRoot, existingFolder));
    await fs.writeFile(path.join(dosRoot, existingFolder, "TOOL.TXT"), "tool");
    await fs.mkdir(path.join(dosRoot, ".dosbox-import-staging"));
    const outside = path.join(tempDir, "outside");
    await fs.mkdir(outside);
    await fs.symlink(outside, path.join(dosRoot, "LINK"));
    expect((await upload("NEWGAME", gameZip())).status).toBe(201);
    const list = (request: Request) => loader({ request } as Parameters<typeof loader>[0]);
    const remove = async (folder: string, admin: boolean, requestOrigin = origin) => {
      const request = await makeRequest("DELETE", new URLSearchParams({ folder }), admin, requestOrigin);
      return action({ request } as Parameters<typeof action>[0]);
    };
    expect((await list(await makeRequest("GET", new URLSearchParams(), false))).status).toBe(401);
    expect(await (await list(await makeRequest("GET", new URLSearchParams()))).json()).toEqual({
      folders: [{ name: "NEWGAME", uploaded: true }, { name: existingFolder, uploaded: false }],
    });
    expect((await remove("NEWGAME", false)).status).toBe(401);
    expect((await remove("NEWGAME", true, "https://other.example")).status).toBe(400);
    expect((await remove(".dosbox-import-staging", true)).status).toBe(404);
    expect((await remove("LINK", true)).status).toBe(404);
    expect((await remove("../dos", true)).status).toBe(404);
    expect((await remove(existingFolder, true)).status).toBe(204);
    expect((await remove("NEWGAME", true)).status).toBe(204);
    expect(await fs.readdir(dosRoot)).toEqual([".dosbox-import-staging", "BASE.TXT", "LINK"]);
    const bundle = unzipSync(await fs.readFile(path.join(tempDir, "cache", "bundle.zip")));
    expect(bundle["NEWGAME/RUN.BAT"]).toBeUndefined();
    expect(bundle[`${existingFolder}/TOOL.TXT`]).toBeUndefined();
    expect(bundle["BASE.TXT"]).toEqual(strToU8("base"));
  });
});
