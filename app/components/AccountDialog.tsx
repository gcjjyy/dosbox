import { useEffect, useRef, useState } from "react";
import { Cloud, Download, X } from "lucide-react";
import type { AccountAction } from "../lib/account-client";

interface Props {
  user: string | null;
  canImport: boolean;
  onClose: () => void;
  onAccount: (action: AccountAction, username?: string, password?: string) => Promise<void>;
  onBackup: () => Promise<void>;
  onImport: () => Promise<void>;
}

export function AccountDialog({ user, canImport, onClose, onAccount, onBackup, onImport }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function run(job: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try { await job(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <dialog ref={ref} className="opt-dialog media-dialog account-dialog" aria-labelledby="account-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <header className="opt-header">
        <h2 id="account-title" className="opt-title">계정 및 동기화</h2>
        <button type="button" className="opt-close" onClick={onClose} disabled={busy} aria-label="닫기"><X size={15} /></button>
      </header>
      <p className="media-intro">계정에 저장한 C 드라이브 변경 사항은 다른 기기에서 로그인하거나 새로고침하면 불러옵니다. 실행 중인 메모리와 디스크 이미지는 제외됩니다.</p>
      <form onSubmit={e => {
        e.preventDefault();
        if (!user) {
          const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "register" ? "register" : "login";
          void run(() => onAccount(action, username, password));
        }
      }}>
        <fieldset disabled={busy}>
          {user ? (
            <>
              <div className="media-row">
                <Cloud size={20} aria-hidden="true" />
                <div className="media-info"><h3>{user}</h3>개인 저장 공간 · 최대 16 MiB</div>
                <div className="media-controls">
                  <button type="button" onClick={() => void run(() => onAccount("logout"))}>로그아웃</button>
                </div>
              </div>
              <div className="media-controls">
                <button type="button" onClick={() => void run(onBackup)}><Download size={14} />현재 변경 사항 백업</button>
                {canImport && <button type="button" onClick={() => void run(onImport)}>브라우저 저장 가져오기</button>}
              </div>
              <details>
                <summary>계정 삭제</summary>
                <p className="media-help">계정의 모든 저장 데이터가 영구 삭제됩니다.</p>
                <label>비밀번호<input type="password" autoComplete="current-password" value={password}
                  onChange={e => setPassword(e.target.value)} /></label>
                <div className="media-controls">
                  <button type="button" onClick={() => void run(() => onAccount("delete", user, password))}>계정 삭제</button>
                </div>
              </details>
            </>
          ) : (
            <>
              <label>아이디<input autoComplete="username" value={username} required maxLength={24} placeholder="한글, 영문, 숫자, _ 또는 - · 2~24자"
                onChange={e => setUsername(e.target.value)} /></label>
              <label>비밀번호<input type="password" autoComplete="current-password" value={password} required minLength={8} maxLength={128}
                placeholder="8~128자" onChange={e => setPassword(e.target.value)} /></label>
              <div className="media-controls">
                <button className="media-insert" type="submit" value="login">로그인</button>
                <button type="submit" value="register">계정 만들기</button>
              </div>
              <p className="media-help">이 브라우저의 저장 데이터는 따로 유지됩니다. 로그인한 뒤 빈 계정으로 가져올 수 있습니다.</p>
            </>
          )}
        </fieldset>
      </form>
      {error && <p role="alert" className="media-error">{error}</p>}
      {busy && <p role="status" className="media-help">처리 중…</p>}
    </dialog>
  );
}
