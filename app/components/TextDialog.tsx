import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export function TextDialog({ onClose, onText, korean }: {
  onClose: () => void;
  onText: (text: string) => void;
  korean: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="opt-dialog media-dialog account-dialog" aria-labelledby="text-title"
      onCancel={e => { e.preventDefault(); onClose(); }}>
      <header className="opt-header">
        <h2 id="text-title" className="opt-title">DOS 문자 입력</h2>
        <button type="button" className="opt-close" onClick={onClose} aria-label="닫기"><X size={15} /></button>
      </header>
      <form onSubmit={e => {
        e.preventDefault();
        if (!value) return;
        onText(value.normalize("NFC"));
        onClose();
      }}>
        <label>{korean ? "한글 및 영문 · CP949" : "영문 · CP437"}
          <input autoFocus autoComplete="off" spellCheck="false" aria-label="DOS에 보낼 글자" maxLength={120}
            onChange={e => setValue(e.target.value)} value={value} />
        </label>
        <p className="media-help">글자만 보냅니다. 명령 실행은 DOS 화면에서 Enter를 누르세요.
          {!korean && " 한글을 입력하려면 설정에서 CP949를 선택하세요."}</p>
        <div className="media-controls">
          <button type="submit" className="media-insert" disabled={!value}>보내기</button>
        </div>
      </form>
    </dialog>
  );
}
