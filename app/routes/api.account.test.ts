import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { zipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const origin = "https://dosbox.example";
const password = "test passphrase 123";
const sample = new Uint8Array(zipSync({ "GAME/SAVE.DAT": Uint8Array.of(0, 123, 234) }));
let temp: string;
let dir: string;

beforeEach(async () => {
  temp = await fs.mkdtemp(path.join(os.tmpdir(), "dosbox-users-"));
  dir = path.join(temp, "private");
  await fs.mkdir(path.join(temp, "dos"));
  vi.stubEnv("DOS_ROOT", path.join(temp, "dos"));
  vi.stubEnv("DOSBOX_PUBLIC_ORIGIN", origin);
  vi.stubEnv("DOSBOX_ACCOUNT_DIR", dir);
  vi.stubEnv("DOSBOX_ACCOUNT_QUOTA_BYTES", String(1024 ** 3));
  vi.resetModules();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(temp, { recursive: true, force: true });
});

async function account(body?: object, cookie = "", source = origin, view?: string) {
  const route = await import("./api.account");
  const request = new Request(origin + "/api/account", {
    method: body ? "POST" : "GET",
    headers: {
      cookie, origin: source, "content-type": "application/json",
      ...(view && { "X-Dosbox-View": view }),
    },
    body: body && JSON.stringify(body),
  });
  return (body ? route.action : route.loader)({ request });
}

function cookieOf(response: Response) {
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!.split(";")[0]!;
}

async function signIn(username: string, action = "register", previous = "") {
  return cookieOf(await account({ username, password, action }, previous));
}

async function save(cookie: string, method = "GET", tag?: string, data = sample, source = origin, view?: string) {
  const route = await import("./api.account.save");
  const headers = new Headers({ cookie, origin: source, "content-type": "application/octet-stream" });
  if (tag) headers.set("if-match", tag);
  if (view) headers.set("X-Dosbox-View", view);
  const request = new Request(origin + "/api/account/save", {
    method, headers, body: method === "PUT" ? data : undefined,
  });
  return (method === "GET" ? route.loader : route.action)({ request });
}

async function revision(cookie: string) {
  const response = await save(cookie);
  expect(response.status).toBe(200);
  const tag = response.headers.get("etag")!;
  expect(tag).toMatch(/^"[a-zA-Z0-9_-]+"$/);
  return tag;
}

it("uses a dedicated private store, normalized names and opaque, revocable secure cookies", { timeout: 30000 }, async () => {
  const anonymous = await account();
  expect(await anonymous.json()).toEqual({ user: null });
  expect(anonymous.headers.has("X-Dosbox-Revision")).toBe(false);
  expect(anonymous.headers.get("cache-control")).toBe("private, no-store");
  const result = await account({ action: "register", username: "  한글Player ".normalize("NFD"), password });
  const cookie = cookieOf(result);
  const setCookie = result.headers.get("set-cookie")!;
  expect(cookie).toMatch(/^__Host-dosbox-user=[a-zA-Z0-9_-]{43}$/);
  expect(setCookie).toContain("Path=/; HttpOnly; Secure; SameSite=Lax");
  expect(setCookie).not.toContain("Domain=");
  expect(await result.json()).toEqual({ user: "한글Player" });
  expect(await (await account(undefined, cookie)).json()).toEqual({ user: "한글Player" });
  expect((await account({ action: "register", username: "한글PLAYER", password })).status).toBe(409);
  expect((await fs.stat(dir)).mode & 0o777).toBe(0o700);
  const db = path.join(dir, "accounts.sqlite");
  expect((await fs.stat(db)).mode & 0o777).toBe(0o600);
  const bytes = await fs.readFile(db);
  expect(bytes.includes(password)).toBe(false);
  expect(bytes.includes(cookie.split("=")[1]!)).toBe(false);
  const loaded = await save(cookie);
  expect(loaded.headers.get("X-Dosbox-Account")).toBe(encodeURIComponent("한글Player"));
  const summary = await account(undefined, cookie);
  expect(summary.headers.get("X-Dosbox-Revision")).toBe(loaded.headers.get("etag"));
  expect(summary.headers.get("cache-control")).toBe("private, no-store");
  const denied = await account(undefined, cookie, "https://other.example");
  expect(denied.status).toBe(403);
  expect(denied.headers.has("X-Dosbox-Revision")).toBe(false);
  const next = await signIn("한글player", "login", cookie);
  expect(next).not.toBe(cookie);
  expect((await save(cookie)).status).toBe(401);
  expect((await save(next, "PUT", loaded.headers.get("etag")!)).status).toBe(412);
  expect((await account({ action: "logout" }, next)).headers.get("set-cookie")).toContain("Max-Age=0");
  const revoked = await account(undefined, next);
  expect(await revoked.json()).toEqual({ user: null });
  expect(revoked.headers.has("X-Dosbox-Revision")).toBe(false);
  expect((await save(next)).status).toBe(401);
});

it("guards save downloads and account changes against a cookie replaced in a sibling tab", { timeout: 30000 }, async () => {
  const first = await signIn("alice");
  const view = (await account(undefined, first)).headers.get("X-Dosbox-View")!;
  expect(view).toBeTruthy();
  expect(view).not.toBe(first.split("=")[1]);
  const read = (cookie: string) => save(cookie, "GET", undefined, sample, origin, view);
  expect((await read(first)).status).toBe(200);
  expect((await save(first, "PUT", await revision(first))).status).toBe(204);
  expect((await account(undefined, first)).headers.get("X-Dosbox-View")).toBe(view);

  const next = await signIn("alice", "login", first);
  const current = (await account(undefined, next)).headers.get("X-Dosbox-View")!;
  expect(current).not.toBe(view);
  expect((await read(next)).status).toBe(409);
  expect((await account({ action: "delete", password }, next, origin, view)).status).toBe(409);
  expect((await account({ action: "logout" }, next, origin, view)).status).toBe(409);
  expect((await save(next)).status).toBe(200);
  expect((await account({ action: "logout" }, next, origin, current)).status).toBe(200);
  expect((await save(next)).status).toBe(401);
});

it("isolates accounts, checks session-bound revisions and allows exactly one concurrent writer", { timeout: 30000 }, async () => {
  const a = await signIn("alice");
  const b = await signIn("bob");
  const other = await signIn("Alice", "login");
  const first = await revision(a);
  const second = await revision(b);
  const stale = await revision(other);
  expect(first).not.toBe(second);
  expect((await save(b, "PUT", first)).status).toBe(412);
  expect((await save(a, "PUT")).status).toBe(428);
  expect((await save(a, "PUT", "*")).status).toBe(412);
  const attempts = await Promise.all([save(a, "PUT", first), save(other, "PUT", stale)]);
  expect(attempts.map(x => x.status).sort()).toEqual([204, 412]);
  const accepted = attempts[0]!.status === 204 ? a : other;
  expect(attempts.find(x => x.status === 204)?.headers.get("etag")).toBe(await revision(accepted));
  // A second device sees the update with its own session-bound tag.
  for (const [cookie, before] of [[a, first], [other, stale]] as const) {
    const summary = await account(undefined, cookie);
    expect(await summary.json()).toEqual({ user: "alice" });
    expect(summary.headers.get("X-Dosbox-Revision")).toBe(await revision(cookie));
    expect(summary.headers.get("X-Dosbox-Revision")).not.toBe(before);
  }
  expect((await account(undefined, b)).headers.get("X-Dosbox-Revision")).toBe(second);
  const loaded = await save(other);
  expect(loaded.headers.get("X-Dosbox-Account")).toBe("alice");
  expect((await save(b)).headers.get("X-Dosbox-Account")).toBe("bob");
  expect(loaded.headers.get("cache-control")).toContain("no-store");
  expect(new Uint8Array(await loaded.arrayBuffer())).toEqual(sample);
  expect((await (await save(b)).arrayBuffer()).byteLength).toBe(0);
  expect((await save(a, "DELETE", first)).status).toBe(412);
  expect((await save(a, "DELETE", await revision(a))).status).toBe(204);
  expect((await (await save(other)).arrayBuffer()).byteLength).toBe(0);
  expect((await save(a, "PUT", await revision(a), new Uint8Array())).status).toBe(204);
  expect(await fs.readdir(path.join(temp, "dos"))).toEqual([]);
});

it("requires a password for deletion and revokes all sessions, including old tabs", { timeout: 30000 }, async () => {
  const a = await signIn("alice");
  const other = await signIn("alice", "login");
  const old = await revision(a);
  expect((await save(a, "PUT", old)).status).toBe(204);
  expect((await account({ action: "delete", password: "not my password" }, a)).status).toBe(401);
  expect((await account({ action: "delete", username: "bob", password }, a)).status).toBe(401);
  expect(await (await account({ action: "delete", password }, a)).json()).toEqual({ user: null });
  expect((await save(other)).status).toBe(401);
  expect((await save(a)).status).toBe(401);
  const fresh = await signIn("alice");
  expect(await revision(fresh)).not.toEqual(old);
  expect((await (await save(fresh)).arrayBuffer()).byteLength).toBe(0);
});

it("rejects cross-site requests, client-supplied owner IDs, invalid passwords, oversized and invalid ZIPs", { timeout: 30000 }, async () => {
  const action = { action: "register", username: "bob", password };
  expect((await account(action, "", "https://other.example")).status).toBe(403);
  expect((await account({ ...action, owner: "alice" })).status).toBe(400);
  expect((await account({ ...action, password: "short" })).status).toBe(400);
  expect((await account({ ...action, username: "../alice" })).status).toBe(400);
  expect((await account({ ...action, password: "a".repeat(4096) })).status).toBe(413);
  const a = await signIn("alice");
  const tag = await revision(a);
  expect((await save(a, "GET", tag, sample, "https://other.example")).status).toBe(403);
  expect((await save(a, "PUT", tag, sample, "https://other.example")).status).toBe(403);
  expect((await save(a, "PUT", tag, Uint8Array.of(0, 1))).status).toBe(400);
  expect((await save(a, "PUT", tag, new Uint8Array(16 * 1024 * 1024 + 1))).status).toBe(413);
  expect(await revision(a)).toBe(tag);
});

it("checks global quota inside the write transaction without destroying previous saves", { timeout: 30000 }, async () => {
  const a = await signIn("alice");
  const b = await signIn("bob");
  vi.stubEnv("DOSBOX_ACCOUNT_QUOTA_BYTES", String(sample.length));
  expect((await save(a, "PUT", await revision(a))).status).toBe(204);
  expect((await save(a, "PUT", await revision(a))).status).toBe(204);
  const tag = await revision(b);
  expect((await save(b, "PUT", tag)).status).toBe(507);
  expect(await revision(b)).toBe(tag);
  expect((await save(a, "DELETE", await revision(a))).status).toBe(204);
  expect((await save(b, "PUT", tag)).status).toBe(204);
});

it("rejects public and symlinked directories without exposing details", { timeout: 30000 }, async () => {
  const action = { action: "register", username: "alice", password };
  vi.stubEnv("DOSBOX_ACCOUNT_DIR", path.join(temp, "dos", "leak"));
  const response = await account(action);
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain(temp);
  vi.stubEnv("DOSBOX_ACCOUNT_DIR", dir);
  await fs.symlink(path.join(temp, "dos"), dir);
  expect((await account(action)).status).toBe(503);
  expect(await fs.readdir(path.join(temp, "dos"))).toEqual([]);
});

it("limits parallel scrypt work and repeated sign-in attempts", { timeout: 30000 }, async () => {
  const attempts = await Promise.all(Array.from({ length: 9 }, () =>
    account({ action: "login", username: "nobody", password })));
  expect(attempts.some(x => x.status === 429)).toBe(true);
  expect((await account({ action: "login", username: "nobody", password })).status).toBe(429);
});

it("rechecks the session after a paused upload", { timeout: 30000 }, async () => {
  const cookie = await signIn("alice");
  const tag = await revision(cookie);
  const route = await import("./api.account.save");
  let resume!: () => void;
  const body = new ReadableStream({
    start(controller) {
      resume = () => { controller.enqueue(sample); controller.close(); };
    },
  });
  const request = new Request(origin + "/api/account/save", {
    method: "PUT", body, duplex: "half",
    headers: { cookie, origin, "content-type": "application/octet-stream", "if-match": tag },
  } as RequestInit);
  const pending = route.action({ request });
  await account({ action: "logout" }, cookie);
  resume();
  expect((await pending).status).toBe(401);
  const fresh = await signIn("alice", "login");
  expect((await (await save(fresh)).arrayBuffer()).byteLength).toBe(0);
});

it("ignores client IP headers by default when applying registration limits", async () => {
  vi.stubEnv("DOSBOX_TRUST_REAL_IP", "0");
  const route = await import("./api.account");
  for (let n = 1; n <= 6; n++) {
    const request = new Request(origin + "/api/account", {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-real-ip": "192.0.2." + n },
      body: JSON.stringify({ action: "register", username: "user" + n, password: "" }),
    });
    expect((await route.action({ request })).status).toBe(n === 6 ? 429 : 400);
  }
});
