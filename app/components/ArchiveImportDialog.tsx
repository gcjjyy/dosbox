import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArchiveFolderExistsError, DOS_FOLDER_PATTERN, MAX_ARCHIVE_BYTES,
  fetchDosFolders, uploadArchive, type ArchiveImportResult, type DosFolder,
} from "../lib/archive-upload";

export function ArchiveImportDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [folder, setFolder] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [folders, setFolders] = useState<DosFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<(ArchiveImportResult & { updated: boolean }) | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    const controller = new AbortController();
    // The upload response still reports a conflict if the preflight list is unavailable.
    fetchDosFolders(controller.signal).then(setFolders).catch(() => {});
    return () => {
      controller.abort();
      dialog?.close();
    };
  }, []);

  function selectFile(next: File | null) {
    setFile(next);
    setError(null);
    if (!next) return;
    if (!/\.zip$/i.test(next.name)) {
      setError("ZIP 파일을 선택해 주세요.");
    } else if (next.size === 0) {
      setError("빈 파일은 등록할 수 없습니다.");
    } else if (next.size > MAX_ARCHIVE_BYTES) {
      setError("64 MiB 이하의 ZIP 파일을 선택해 주세요.");
    }
    if (!folder) {
      setFolder(next.name.replace(/\.zip$/i, "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 8));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || submitting) return;
    const replace = folders?.some((entry) => entry.uploaded && entry.name.toUpperCase() === folder) ?? false;
    const confirmUpdate = () => window.confirm(
      `C:\\${folder} 폴더를 업데이트하시겠어요?\n기존 파일과 저장 데이터는 새 ZIP의 내용으로 교체됩니다.`,
    );
    if (replace && !confirmUpdate()) return;
    setError(null);
    setSubmitting(true);
    try {
      try {
        setResult({ ...await uploadArchive(file, folder, replace), updated: replace });
      } catch (err) {
        if (!(err instanceof ArchiveFolderExistsError) || replace) throw err;
        if (confirmUpdate()) setResult({ ...await uploadArchive(file, folder, true), updated: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "업로드에 실패했습니다.");
    } finally {
      setSubmitting(false);
    }
  }

  const fileIsValid = file && /\.zip$/i.test(file.name) && file.size > 0 && file.size <= MAX_ARCHIVE_BYTES;
  const inputClass = "w-full rounded border border-gray-700 bg-gray-800 px-3 py-2";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="archive-import-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
      className="m-auto max-h-[90dvh] w-[90vw] max-w-sm overflow-y-auto rounded-lg border border-gray-700 bg-gray-900 p-6 text-gray-100 shadow-xl backdrop:bg-black/60"
    >
      <h2 id="archive-import-title" className="mb-4 text-lg font-semibold">ZIP 등록</h2>
      {result ? (
        <>
          <p role="status" className="text-sm">
            <strong>C:\{result.folder}</strong>에 파일 {result.files}개를 {result.updated ? "업데이트했습니다." : "등록했습니다."}
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded px-3 py-2 text-sm hover:bg-gray-800">
              닫기
            </button>
            <button type="button" onClick={() => window.location.reload()} className="rounded bg-emerald-700 px-3 py-2 text-sm">
              새로고침하여 적용
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4 text-sm">
          <label className="block">
            <span className="mb-1 block">ZIP 파일 (최대 64 MiB)</span>
            <input
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => selectFile(event.currentTarget.files?.[0] ?? null)}
              disabled={submitting}
              required
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block">폴더 이름</span>
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="font-mono text-gray-400">C:\</span>
              <input
                value={folder}
                onChange={(event) => setFolder(event.currentTarget.value.toUpperCase())}
                placeholder="NEWGAME"
                aria-describedby="archive-folder-hint"
                maxLength={8}
                disabled={submitting}
                required
                className={inputClass}
              />
            </div>
          </label>
          <p id="archive-folder-hint" className="text-xs text-gray-300">
            영문, 숫자, 하이픈, 밑줄로 1~8자. ZIP 최상위에 폴더 하나만 있으면 그 안의 내용이 등록됩니다.
            등록된 파일은 모든 사용자가 볼 수 있습니다.
          </p>
          {submitting && <p role="status">업로드 및 압축 해제 중…</p>}
          {error && <p role="alert" className="text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={submitting} className="rounded px-3 py-2 hover:enabled:bg-gray-800 disabled:opacity-50">
              취소
            </button>
            <button
              type="submit"
              disabled={submitting || !fileIsValid || !DOS_FOLDER_PATTERN.test(folder)}
              className="inline-flex items-center gap-2 rounded bg-emerald-700 px-3 py-2 font-medium disabled:opacity-50"
            >
              {submitting && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              등록
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
