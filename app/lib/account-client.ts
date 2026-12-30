export type AccountAction = "register" | "login" | "logout" | "delete";

async function request(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  if (!response.ok) {
    if (response.status === 412) {
      throw new Error("다른 기기에서 저장했거나 계정이 바뀌었습니다. 현재 파일은 계정 창에서 백업한 뒤 새로고침해 주세요.");
    }
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || "계정 서버에 연결하지 못했습니다.");
  }
  return response;
}

export const accountChannel = "dosbox-account";

export async function changeAccount(action: AccountAction, view: string | null, username?: string, password?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (view) headers.set("X-Dosbox-View", view);
  await request("/api/account", {
    method: "POST", headers,
    body: JSON.stringify({ action, username, password }),
  });
  // Send no identity or save data. Other tabs verify against the server.
  try {
    const channel = new BroadcastChannel(accountChannel);
    channel.postMessage("changed");
    channel.close();
  } catch { /* Focus and visibility checks also cover older browsers. */ }
}

const slot = "/api/account/save";
function revision(response: Response) {
  const tag = response.headers.get("ETag");
  if (!tag) throw new Error("저장 버전을 확인하지 못했습니다.");
  return tag;
}

export async function fetchSlot(user: string, view: string, signal: AbortSignal) {
  const response = await request(slot, { signal, headers: { "X-Dosbox-View": view } });
  if (response.headers.get("X-Dosbox-Account") !== encodeURIComponent(user)) {
    throw new Error("계정이 바뀌었습니다. 새로고침해 주세요.");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { tag: revision(response), bytes: bytes.length ? bytes : null };
}

export async function updateSlot(tag: string | null, bytes: Uint8Array | null) {
  if (!tag) throw new Error("저장 데이터를 먼저 불러와 주세요.");
  if (bytes && bytes.length > 16 * 1024 * 1024) throw new Error("계정 저장 한도는 압축 후 16 MiB입니다.");
  return revision(await request(slot, {
    method: bytes ? "PUT" : "DELETE",
    headers: { "If-Match": tag, "Content-Type": "application/octet-stream" },
    body: bytes ? new Uint8Array(bytes) : undefined,
  }));
}
