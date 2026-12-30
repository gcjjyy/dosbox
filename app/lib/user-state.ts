// Guest saves are binary overlay ZIPs. Older versions stored base64 under this
// localStorage key. Keep it readable and replace it only after a committed save.
const STORAGE_KEY = "dosbox-user-state";
const STORE = "saves";

function legacyStorage(): Storage | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}

function legacyBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function writeLegacy(bytes: Uint8Array): void {
  const storage = legacyStorage();
  if (!storage) throw new Error("브라우저 저장소에 접근할 수 없습니다.");
  // Avoid building a very large base64 string when IndexedDB isn't available.
  if (bytes.length > 3_500_000) throw new DOMException("저장 공간이 부족합니다.", "QuotaExceededError");
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  storage.setItem(STORAGE_KEY, btoa(bin));
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(STORAGE_KEY, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => {
      request.onsuccess = () => request.result.close();
      reject(new Error("다른 탭에서 저장소를 사용 중입니다."));
    };
  });
}

async function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      // A successful request can still be rolled back before commit, e.g. on quota failure.
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("저장 작업이 취소됐습니다."));
    });
  } finally {
    db.close();
  }
}

export async function readUserState(): Promise<Uint8Array | null> {
  const b64 = legacyStorage()?.getItem(STORAGE_KEY);
  if (b64 != null) return legacyBytes(b64);
  if (typeof indexedDB === "undefined") return null;
  const value: unknown = await transact(await openDB(), "readonly", (store) => store.get(STORAGE_KEY));
  if (value === undefined) return null;
  if (!(value instanceof Uint8Array)) throw new Error("잘못된 저장 데이터입니다.");
  return value;
}

export async function writeUserState(bytes: Uint8Array): Promise<void> {
  let db: IDBDatabase;
  try {
    db = await openDB();
  } catch {
    // This key takes precedence on the next boot, even if IndexedDB becomes available.
    writeLegacy(bytes);
    return;
  }
  await transact(db, "readwrite", (store) => store.put(bytes, STORAGE_KEY));
  legacyStorage()?.removeItem(STORAGE_KEY);
}

export async function clearUserState(): Promise<void> {
  const storage = legacyStorage();
  if (typeof indexedDB !== "undefined") {
    await transact(await openDB(), "readwrite", (store) => store.delete(STORAGE_KEY));
  } else if (!storage) {
    throw new Error("브라우저 저장소에 접근할 수 없습니다.");
  }
  storage?.removeItem(STORAGE_KEY);
}

export async function hasUserState(): Promise<boolean> {
  if (legacyStorage()?.getItem(STORAGE_KEY) != null) return true;
  if (typeof indexedDB === "undefined") return false;
  return (await transact(await openDB(), "readonly", (store) => store.count(STORAGE_KEY))) > 0;
}
