import { useEffect, useRef, useState } from "react";
import { Disc3, Download, FilePlus2, HardDrive, LoaderCircle, X } from "lucide-react";
import type { DosEmulator } from "../lib/dos-emulator";
import type { MediaDrive, MountedMedia } from "../vendor/dosbox-r/index.js";

export type MediaState = Partial<Record<MediaDrive, MountedMedia>>;

interface Props {
  emulator: DosEmulator;
  media: MediaState;
  onChange: (next: MediaState) => void;
  onClose: () => void;
}

function describeSize(size: number) {
  return size < 4 * 1024 * 1024
    ? Math.round(size / 1024).toLocaleString() + " KiB"
    : (size / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " MiB";
}

export function MediaDialog({ emulator, media, onChange, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState<MediaDrive | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function act(drive: MediaDrive, file?: File, download = false) {
    if (busy) return;
    const current = media[drive];
    if (current && !download && drive !== "D" && !window.confirm(
      drive + ": 플로피를 꺼내면 내려받지 않은 수정 내용은 사라집니다. 계속할까요?",
    )) return;
    setError("");
    setBusy(drive);
    try {
      if (current && download && drive !== "D") {
        const bytes = await emulator.exportFloppy(drive);
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = current.name.replace(/\.im[gz]$/i, "") + ".img";
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else if (file) {
        const mounted = await emulator.mountMedia(drive, file);
        onChange({ ...media, [drive]: mounted });
      } else {
        await emulator.ejectMedia(drive);
        const next = { ...media };
        delete next[drive];
        onChange(next);
      }
    } catch (e) {
      setError(drive + ": " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(null);
    }
  }

  return (
    <dialog
      ref={ref}
      className="opt-dialog media-dialog"
      aria-labelledby="media-title"
      onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
      onClick={e => {
        if (busy || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      <header className="opt-header">
        <h2 className="opt-title" id="media-title">디스크 이미지</h2>
        <button type="button" className="opt-close" onClick={onClose} disabled={!!busy} aria-label="닫기">
          <X size={15} />
        </button>
      </header>
      <p className="media-intro">이 기기에서 파일을 선택하세요. 서버에 업로드되지 않습니다.</p>
      {(["A", "B", "D"] as const).map(drive => {
        const disk = media[drive];
        const cd = drive === "D";
        const Icon = busy === drive ? LoaderCircle : cd ? Disc3 : HardDrive;
        const label = drive + ": " + (cd ? "CD-ROM" : "플로피");
        const action = disk ? "교체" : "넣기";
        return (
          <section key={drive} className="media-row" aria-label={label}>
            <Icon className={busy === drive ? "toolbar__spinner" : undefined} size={20} aria-hidden="true" />
            <div className="media-info">
              <h3>{label}</h3>
              <div title={disk?.name} className={disk ? "media-file" : undefined}>
                {disk ? disk.name : cd ? "ISO · 읽기 전용" : "IMG · IMZ"}
              </div>
              {disk && <small>{describeSize(disk.size)}{cd ? " · 읽기 전용" : ""}</small>}
            </div>
            <div className="media-controls">
              {disk && !cd && (
                <button type="button" title="IMG 내려받기" aria-label={drive + ": IMG 내려받기"}
                  disabled={!!busy} onClick={() => void act(drive, undefined, true)}>
                  <Download size={14} aria-hidden="true" />
                </button>
              )}
              {disk && (
                <button type="button" aria-label={drive + ": 꺼내기"} disabled={!!busy}
                  onClick={() => void act(drive)}>꺼내기</button>
              )}
              <input type="file" hidden id={"media-" + drive}
                aria-label={label + " 이미지"} accept={cd ? ".iso" : ".img,.imz"} disabled={!!busy}
                onChange={e => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) void act(drive, file);
                }} />
              <button type="button" className="media-insert" disabled={!!busy}
                aria-label={drive + ": " + action}
                onClick={() => document.getElementById("media-" + drive)?.click()}>
                {!disk && <FilePlus2 size={14} aria-hidden="true" />}{action}
              </button>
            </div>
          </section>
        );
      })}
      {error && <p className="media-error" role="alert">{error}</p>}
      <p className="media-help" role="status">
        {busy ? busy + ": 처리 중…" : "DOS에서 A:, B:, D:로 이동하세요. 수정한 플로피는 꺼내거나 페이지를 닫기 전에 IMG로 내려받으세요."}
      </p>
    </dialog>
  );
}
