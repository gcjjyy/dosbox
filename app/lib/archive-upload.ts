export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const DOS_FOLDER_PATTERN = /^[A-Z0-9_-]{1,8}$/;

export interface ArchiveImportResult {
  folder: string;
  files: number;
}

export interface DosFolder {
  name: string;
  uploaded: boolean;
}

export class ArchiveFolderExistsError extends Error {}

export async function uploadArchive(file: File, folder: string, replace: boolean): Promise<ArchiveImportResult> {
  const query = new URLSearchParams({ folder });
  if (replace) query.set("replace", "1");
  const response = await fetch(`/api/import?${query}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/zip" },
    body: file,
  });
  await assertArchiveResponse(response);
  return response.json();
}

export async function fetchDosFolders(signal: AbortSignal): Promise<DosFolder[]> {
  const response = await fetch("/api/import", { credentials: "same-origin", signal });
  await assertArchiveResponse(response);
  const { folders } = await response.json();
  return folders;
}

export async function removeDosFolder(folder: string): Promise<void> {
  const query = new URLSearchParams({ folder });
  const response = await fetch(`/api/import?${query}`, { method: "DELETE", credentials: "same-origin" });
  await assertArchiveResponse(response);
}

async function assertArchiveResponse(response: Response): Promise<void> {
  if (response.ok) return;
  if (response.status === 401) throw new Error("관리자 로그인이 필요합니다.");
  if (response.status === 413) throw new Error("ZIP 또는 압축을 푼 파일이 용량 제한을 초과했습니다.");
  if (response.status >= 500) throw new Error("서버에서 작업을 완료하지 못했습니다. 다시 시도해 주세요.");
  const body = await response.json().catch(() => null);
  if (body?.error === "folder_exists") throw new ArchiveFolderExistsError(body.message);
  throw new Error(body?.message ?? `요청 실패 (HTTP ${response.status})`);
}
