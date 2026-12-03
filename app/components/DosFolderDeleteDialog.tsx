import { useEffect, useRef, useState } from "react";
import { fetchDosFolders, removeDosFolder } from "../lib/archive-upload";

export function DosFolderDeleteDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [folders, setFolders] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = deleting !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    const controller = new AbortController();
    dialog?.showModal();
    fetchDosFolders(controller.signal).then(
      (entries) => setFolders(entries.map(({ name }) => name)),
      () => {
        if (!controller.signal.aborted) setError("DOS 폴더 목록을 불러오지 못했습니다.");
      },
    );
    return () => {
      controller.abort();
      dialog?.close();
    };
  }, []);

  async function deleteFolder(name: string) {
    if (busy || !window.confirm(`C:\\${name} 폴더와 그 안의 파일을 서버에서 삭제하시겠어요?`)) return;
    setError(null);
    setDeleting(name);
    try {
      await removeDosFolder(name);
      setFolders((current) => current?.filter((folder) => folder !== name) ?? []);
      setDeleted(name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "폴더를 삭제하지 못했습니다.");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="dos-folder-delete-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto max-h-[90dvh] w-[90vw] max-w-sm overflow-y-auto rounded-lg border border-gray-700 bg-gray-900 p-6 text-gray-100 shadow-xl backdrop:bg-black/60"
    >
      <h2 id="dos-folder-delete-title" className="mb-4 text-lg font-semibold">DOS 폴더 삭제</h2>
      {folders === null ? (
        !error && <p role="status" className="text-sm text-gray-400">폴더 목록 불러오는 중…</p>
      ) : folders.length === 0 ? (
        <p className="text-sm text-gray-400">C:\에 폴더가 없습니다.</p>
      ) : (
        <ul className="max-h-[45dvh] divide-y divide-gray-800 overflow-y-auto text-sm">
          {folders.map((name) => (
            <li key={name} className="flex items-center justify-between gap-2 py-1">
              <span className="font-mono break-all">C:\{name}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteFolder(name)}
                aria-label={`${name} 삭제`}
                className="shrink-0 rounded px-3 py-2 text-red-300 hover:enabled:bg-gray-800 disabled:opacity-50"
              >
                {deleting === name ? "삭제 중…" : "삭제"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
      {deleted && <p role="status" className="mt-3 text-sm">C:\{deleted} 폴더를 삭제했습니다.</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2 text-sm">
        <button type="button" onClick={onClose} disabled={busy} className="rounded px-3 py-2 hover:enabled:bg-gray-800 disabled:opacity-50">
          닫기
        </button>
        {deleted && (
          <button type="button" onClick={() => window.location.reload()} disabled={busy} className="rounded bg-gray-800 px-3 py-2 disabled:opacity-50">
            새로고침하여 적용
          </button>
        )}
      </div>
    </dialog>
  );
}
