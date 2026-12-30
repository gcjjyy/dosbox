import { homedir } from "node:os";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { closeSync, constants, fstatSync, mkdirSync, openSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { DOS_ROOT } from "./dos-paths";

const COOKIE = "__Host-dosbox-user";
const LIFETIME = 30 * 24 * 60 * 60;
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
const random = () => randomBytes(32).toString("base64url");

export class AccountError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export const invalid = () => new AccountError(400, "invalid", "요청을 확인해 주세요.");
const unauthorized = () => new AccountError(401, "unauthorized", "로그인이 필요합니다.");
const busy = () => new AccountError(429, "rate_limited", "잠시 후 다시 시도해 주세요.");
const exceeded = () => new AccountError(507, "quota", "서버 저장 공간이 부족합니다.");
const wrong = () => new AccountError(401, "invalid_credentials", "아이디 또는 비밀번호가 맞지 않습니다.");

let db: DatabaseSync | undefined;

function openDatabase() {
  const directory = process.env.DOSBOX_ACCOUNT_DIR ?? path.join(homedir(), ".local", "share", "dosbox", "accounts");
  if (!directory || !path.isAbsolute(directory)) throw new Error("Account directory required");
  const root = path.resolve(directory);
  for (const other of [realpathSync(process.cwd()), realpathSync(DOS_ROOT)]) {
    if (root === other || root.startsWith(other + path.sep)) throw new Error("Unsafe account directory");
  }
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = statSync(root);
  if (realpathSync(root) !== root || !dir.isDirectory() || (dir.mode & 0o077) || dir.uid !== process.getuid?.()) {
    throw new Error("Private account directory required");
  }
  const filename = path.join(root, "accounts.sqlite");
  const fd = openSync(filename, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.nlink !== 1 || file.uid !== dir.uid || (file.mode & 0o077)) {
      throw new Error("Unsafe account database");
    }
  } finally { closeSync(fd); }

  // Vitest 2 strips node: from imports of prefix-only builtins.
  const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const store = new sqlite.DatabaseSync(filename);
  try {
    store.exec(`
      PRAGMA busy_timeout=2000;
      PRAGMA foreign_keys=ON;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, username TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
        salt BLOB NOT NULL, verifier BLOB NOT NULL,
        revision TEXT NOT NULL, payload BLOB NOT NULL DEFAULT X''
      );
      CREATE TABLE IF NOT EXISTS sessions (
        digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner, expires);
      CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    `);
    return store;
  } catch (error) {
    store.close();
    throw error;
  }
}

function database() { return db ??= openDatabase(); }

// All work inside this transaction is synchronous, including the second
// session check after a slow upload or password derivation.
function transaction<T>(work: (store: DatabaseSync) => T): T {
  const store = database();
  store.exec("BEGIN IMMEDIATE");
  try {
    const value = work(store);
    store.exec("COMMIT");
    return value;
  } catch (error) {
    store.exec("ROLLBACK");
    throw error;
  }
}

export function sessionCookie(token = "") {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${token ? LIFETIME : 0}`;
}

function sessionKey(request: Request) {
  const token = /(?:^|;\s*)__Host-dosbox-user=([\w-]{43})(?:;|$)/.exec(request.headers.get("cookie") ?? "")?.[1];
  return token && digest(token);
}

type User = { id: string; username: string; salt: Uint8Array; verifier: Uint8Array; revision: string };

function current(request: Request) {
  const key = sessionKey(request);
  if (!key) return;
  const user = database().prepare(`SELECT id, username, salt, verifier, revision FROM users
    JOIN sessions ON users.id = sessions.owner WHERE digest = ? AND expires > ?`).get(key, Date.now()) as User | undefined;
  if (user) return { ...user, view: digest("tab:" + key), tag: '"' + digest(key + user.revision) + '"' };
}

// A public, session-specific identifier lets tabs detect a replaced cookie,
// even when somebody registered a new account with the same username.
// It never authenticates requests. The HttpOnly cookie is still required.
function checkView(request: Request) {
  const expected = request.headers.get("X-Dosbox-View");
  if (expected && expected !== digest("tab:" + sessionKey(request))) {
    throw new AccountError(409, "account_changed", "계정이 바뀌었습니다. 새로고침해 주세요.");
  }
}

// Read identity and save version together without touching the ZIP payload.
export function accountSummary(request: Request) {
  const user = current(request);
  return user ? { name: user.username, tag: user.tag, view: user.view } : null;
}

function requireUser(request: Request) {
  const user = current(request);
  if (!user) throw unauthorized();
  return user;
}

const attempts = new Map<string, { count: number; until: number }>();
function limit(key: string, max: number) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && entry.until > now) {
    if (++entry.count > max) throw busy();
    return;
  }
  if (attempts.size >= 4096) {
    for (const [name, item] of attempts) if (item.until <= now) attempts.delete(name);
    if (attempts.size >= 4096) throw busy();
  }
  attempts.set(key, { count: 1, until: now + 60_000 });
}

let hashing = 0;
async function derive(password: string, salt: Uint8Array): Promise<Buffer> {
  if (hashing >= 2) throw busy();
  hashing++;
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
        (error, value) => error ? reject(error) : resolve(value));
    });
  } finally { hashing--; }
}

export async function changeAccount(request: Request, action: "register" | "login" | "delete" | "logout",
                                    username?: string, password?: string) {
  checkView(request);
  const previous = sessionKey(request);
  if (action === "logout") {
    if (previous) database().prepare("DELETE FROM sessions WHERE digest = ?").run(previous);
    return { user: null, cookie: sessionCookie() };
  }
  limit("all", 120);
  const ip = (process.env.DOSBOX_TRUST_REAL_IP === "1" && request.headers.get("x-real-ip")) || "local";
  limit("ip:" + ip, 15);
  if (action === "register") limit("signup:" + ip, 5);

  const owner = action === "delete" ? requireUser(request) : undefined;
  const name = (username ?? owner?.username ?? "").normalize("NFC").trim();
  const key = name.toLowerCase();
  if (!/^[가-힣A-Za-z0-9_-]{2,24}$/.test(name)) {
    throw new AccountError(400, "username", "아이디는 한글, 영문, 숫자, _ 또는 -로 2~24자를 입력해 주세요.");
  }
  if (!password || password.length < 8 || password.length > 128 || !password.trim()) {
    throw new AccountError(400, "password", "비밀번호는 8~128자로 입력해 주세요.");
  }
  if (owner && key !== owner.username.toLowerCase()) throw wrong();
  limit("name:" + key, 8);

  const existing = owner ?? database().prepare("SELECT id, username, salt, verifier FROM users WHERE name_key = ?")
    .get(key) as User | undefined;
  const registering = action === "register";
  const salt = registering || !existing ? randomBytes(16) : existing.salt;
  const verifier = await derive(password, salt);
  if (!registering && (!existing || !timingSafeEqual(existing.verifier, verifier))) throw wrong();

  return transaction(store => {
    if (owner) {
      if (requireUser(request).id !== owner.id) throw unauthorized();
      store.prepare("DELETE FROM users WHERE id = ?").run(owner.id);
      return { user: null, cookie: sessionCookie() };
    }
    const id = registering ? random() : existing!.id;
    if (registering) {
      if (Number(store.prepare("SELECT count(*) AS n FROM users").get()?.n) >= 10000) throw exceeded();
      const inserted = store.prepare(`INSERT INTO users(id, username, name_key, salt, verifier, revision)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(name_key) DO NOTHING`).run(id, name, key, salt, verifier, random());
      if (!inserted.changes) throw new AccountError(409, "taken", "이미 사용 중인 아이디입니다.");
    } else if (!store.prepare("SELECT 1 FROM users WHERE id = ?").get(id)) {
      throw wrong(); // deleted while checking the password
    }
    if (previous) store.prepare("DELETE FROM sessions WHERE digest = ?").run(previous);
    const token = random();
    store.prepare("DELETE FROM sessions WHERE expires <= ?").run(Date.now());
    store.prepare(`DELETE FROM sessions WHERE digest IN
      (SELECT digest FROM sessions WHERE owner = ? ORDER BY expires DESC LIMIT -1 OFFSET 15)`).run(id);
    store.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(digest(token), id, Date.now() + LIFETIME * 1000);
    return { user: registering ? name : existing!.username, cookie: sessionCookie(token) };
  });
}

export function readSave(request: Request) {
  checkView(request);
  const key = sessionKey(request);
  if (!key) throw unauthorized();
  // The account shown by the page can be stale after a login in a sibling
  // tab. Read the name, revision and bytes together so the UI can check it.
  const row = database().prepare(`SELECT username, payload, revision FROM users
    JOIN sessions ON users.id = sessions.owner WHERE digest = ? AND expires > ?`).get(key, Date.now());
  if (!row) throw unauthorized();
  return {
    user: row.username as string,
    bytes: row.payload as Uint8Array<ArrayBuffer>,
    tag: '"' + digest(key + row.revision) + '"',
  };
}

export function checkRevision(request: Request) {
  const user = requireUser(request);
  const tag = request.headers.get("if-match");
  if (!tag) throw new AccountError(428, "revision_required", "저장 데이터를 먼저 불러와 주세요.");
  if (tag !== user.tag) throw new AccountError(412, "stale", "다른 곳에서 저장했거나 계정이 변경되었습니다.");
  return user;
}

export const SAVE_LIMIT = 16 * 1024 * 1024;

export function writeSave(request: Request, bytes: Uint8Array) {
  return transaction(store => {
    const user = checkRevision(request);
    if (bytes.length > SAVE_LIMIT) throw new AccountError(413, "too_large", "저장 파일이 너무 큽니다.");
    const quota = Number(process.env.DOSBOX_ACCOUNT_QUOTA_BYTES ?? 1024 ** 3);
    if (!Number.isSafeInteger(quota) || quota <= 0) throw new Error("Invalid account quota");
    const used = store.prepare("SELECT sum(length(payload)) AS used FROM users WHERE id <> ?").get(user.id)?.used;
    if (bytes.length && Number(used ?? 0) + bytes.length > quota) throw exceeded();
    const revision = random();
    store.prepare("UPDATE users SET payload = ?, revision = ? WHERE id = ?").run(bytes, revision, user.id);
    return '"' + digest(sessionKey(request)! + revision) + '"';
  });
}

export async function readBody(request: Request, max: number) {
  const tooLarge = () => new AccountError(413, "too_large", "요청 크기가 제한을 초과했습니다.");
  const expected = Number(request.headers.get("content-length") ?? 0);
  if (!Number.isSafeInteger(expected) || expected < 0) throw invalid();
  if (expected > max) throw tooLarge();
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (reader) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  }
  if (request.headers.has("content-length") && expected !== total) throw invalid();
  return Buffer.concat(chunks, total);
}

export async function accountResponse(request: Request, methods: string[], run: () => Response | Promise<Response>) {
  let result: Response;
  try {
    if (!methods.includes(request.method)) throw new AccountError(405, "method", "지원하지 않는 요청입니다.");
    const site = request.headers.get("sec-fetch-site");
    const origin = request.headers.get("origin");
    const expected = new URL(process.env.DOSBOX_PUBLIC_ORIGIN ?? request.url).origin;
    if ((site && site !== "same-origin") || ((request.method !== "GET" || origin !== null) && origin !== expected)) {
      throw new AccountError(403, "origin", "같은 사이트에서만 요청할 수 있습니다.");
    }
    result = await run();
  } catch (error) {
    const failure = error instanceof AccountError ? error
      : new AccountError(503, "unavailable", "계정 저장소를 사용할 수 없습니다.");
    result = Response.json({ error: failure.code, message: failure.message }, { status: failure.status });
  }
  result.headers.set("Cache-Control", "private, no-store");
  result.headers.set("X-Content-Type-Options", "nosniff");
  result.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return result;
}
