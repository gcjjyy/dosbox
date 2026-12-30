import { afterEach, expect, test, vi } from "vitest";
import { clearUserState, hasUserState, readUserState, writeUserState } from "./user-state";

const key = "dosbox-user-state";

function local() {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => data.set(name, value),
    removeItem: (name: string) => data.delete(name),
  });
  return data;
}

// Minimal transaction double. An aborted transaction discards its writes even
// if the individual request already returned its result.
function database() {
  let stored: Uint8Array | undefined;
  const db = {
    failCommit: false,
    close: vi.fn(),
    transaction() {
      let pending = stored;
      const tx = {
        error: new DOMException("full", "QuotaExceededError"),
        oncomplete() {},
        onabort() {},
        objectStore: () => ({
          get: () => ({ result: stored }),
          put: (value: Uint8Array) => { pending = value.slice(); return { result: key }; },
          count: () => ({ result: stored ? 1 : 0 }),
          delete: () => { pending = undefined; return { result: undefined }; },
        }),
      };
      queueMicrotask(() => {
        if (db.failCommit) return tx.onabort();
        stored = pending;
        tx.oncomplete();
      });
      return tx;
    },
  };
  vi.stubGlobal("indexedDB", {
    open: () => {
      const request = { result: db, onsuccess() {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  return db;
}

afterEach(() => vi.unstubAllGlobals());

test("loads legacy saves and only migrates on an explicit successful write", async () => {
  const data = local();
  data.set(key, "AP+A");
  database();
  expect(await hasUserState()).toBe(true);
  expect(await readUserState()).toEqual(Uint8Array.of(0, 255, 128));
  expect(data.has(key)).toBe(true);
  await writeUserState(Uint8Array.of(9));
  expect(data.has(key)).toBe(false);
  expect(await readUserState()).toEqual(Uint8Array.of(9));
});

test("stores a binary overlay larger than the localStorage limit and clears it", async () => {
  const data = local();
  const db = database();
  const bytes = new Uint8Array(6 * 1024 * 1024);
  bytes.set([1, 2, 3], bytes.length - 3);
  expect(await readUserState()).toBeNull();
  await writeUserState(bytes);
  expect(data.size).toBe(0);
  expect(await hasUserState()).toBe(true);
  const saved = await readUserState();
  expect(saved?.length).toBe(bytes.length);
  expect(saved?.slice(-3)).toEqual(Uint8Array.of(1, 2, 3));
  await clearUserState();
  expect(await hasUserState()).toBe(false);
  expect(await readUserState()).toBeNull();
  expect(db.close).toHaveBeenCalledTimes(7);
});

test("commit failures leave the previous save intact", async () => {
  const data = local();
  const db = database();
  data.set(key, "Aw==");
  db.failCommit = true;
  await expect(writeUserState(Uint8Array.of(8))).rejects.toMatchObject({ name: "QuotaExceededError" });
  expect(await readUserState()).toEqual(Uint8Array.of(3));
  db.failCommit = false;
  await writeUserState(Uint8Array.of(4));
  db.failCommit = true;
  await expect(writeUserState(Uint8Array.of(5))).rejects.toThrow();
  await expect(clearUserState()).rejects.toThrow();
  db.failCommit = false;
  expect(await readUserState()).toEqual(Uint8Array.of(4));
});

test("falls back to legacy storage when IndexedDB is unavailable", async () => {
  const data = local();
  vi.stubGlobal("indexedDB", undefined);
  await writeUserState(Uint8Array.of(0, 255, 128));
  expect(data.get(key)).toBe("AP+A");
  await expect(writeUserState(new Uint8Array(6 * 1024 * 1024))).rejects.toThrow();
  expect(await readUserState()).toEqual(Uint8Array.of(0, 255, 128));
  await clearUserState();
  expect(await hasUserState()).toBe(false);
});

test("invalid legacy data is reported without erasing it", async () => {
  const data = local();
  data.set(key, "%%%");
  await expect(readUserState()).rejects.toThrow();
  expect(data.get(key)).toBe("%%%");
});

test("reports unavailable browser storage instead of confirming a save or reset", async () => {
  vi.stubGlobal("indexedDB", undefined);
  vi.stubGlobal("localStorage", undefined);
  await expect(writeUserState(Uint8Array.of(1))).rejects.toThrow();
  await expect(clearUserState()).rejects.toThrow();
});
