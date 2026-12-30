import {
  Keyboard,
  VolumeX,
  Disc3,
  Languages,
  CircleUserRound,
  Cloud,
  Settings,
  Trash2,
  Save,
  Upload,
  FolderX,
  HardDrive,
  KeyRound,
  Power,
  LoaderCircle,
} from "lucide-react";
import { useId, type ComponentPropsWithoutRef } from "react";
import { AUDIO_UNLOCK_TARGET_PROPS } from "../lib/dos-audio-unlock-target";
import { version } from "../../package.json";

export interface ToolbarProps {
  user: string | null;
  onAccountClick: () => void;
  isAdmin: boolean;
  saving: boolean;
  vkbVisible: boolean;
  onVkbToggle: () => void;
  onOptionsClick: () => void;
  onTextClick: () => void;
  onMediaClick: () => void;
  onAudioEnable?: () => void;
  audioUnlocking: boolean;
  mediaReady: boolean;
  mediaInserted: boolean;
  // Per-user state save
  savingUserState: boolean;
  hasUserState: boolean;
  onUserSave: () => void;
  onUserDelete: () => void;
  // Admin actions
  onLoginClick: () => void;
  onLogout: () => void;
  onSave: () => void;
  onImportClick: () => void;
  onFolderDeleteClick: () => void;
}

// lucide icons tuned to the toolbar's thin-stroke family: 13px glyph, 1.75
// stroke inside the 26px chrome. (The old hand-rolled set was 14px @ 1.2 on a
// 16 viewBox; 1.75/24 ≈ the same perceived weight.)
const ICON = { size: 13, strokeWidth: 1.75, "aria-hidden": true } as const;

function ToolbarButton({
  description,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<"button"> & { description: string }) {
  const tooltipId = useId();
  return (
    <span className="toolbar__action">
      <button
        {...props}
        type="button"
        className={className ? `toolbar__icon ${className}` : "toolbar__icon"}
        aria-describedby={tooltipId}
      >
        {children}
      </button>
      <span id={tooltipId} role="tooltip" className="toolbar__tooltip">
        <span>{description}</span>
      </span>
    </span>
  );
}

export function Toolbar({
  user, onAccountClick,
  isAdmin,
  saving,
  vkbVisible,
  onVkbToggle,
  onOptionsClick,
  onTextClick, onMediaClick,
  onAudioEnable, audioUnlocking,
  mediaReady,
  mediaInserted,
  savingUserState,
  hasUserState,
  onUserSave,
  onUserDelete,
  onLoginClick,
  onLogout,
  onSave,
  onImportClick,
  onFolderDeleteClick,
}: ToolbarProps) {
  return (
    <header className="toolbar">
      <h1 className="toolbar__brand">
        <img className="toolbar__logo" width="24" height="24" src="/favicon-96x96.png?v=r" alt="" />
        <span className="toolbar__brand-name">DOSBOX-R</span>
        <span className="toolbar__brand-cursor" aria-hidden="true">_</span>
        <span className="toolbar__brand-dot" aria-hidden="true" />
        <span className="toolbar__brand-version">v{version}</span>
      </h1>
      <div className="toolbar__right">
        {onAudioEnable && (
          <ToolbarButton
            {...AUDIO_UNLOCK_TARGET_PROPS}
            onClick={onAudioEnable}
            disabled={audioUnlocking}
            className="toolbar__icon--active toolbar__audio"
            description="탭하여 음소거 해제"
            aria-label={audioUnlocking ? "음소거 해제 중" : "탭하여 음소거 해제"}
          >
            <VolumeX {...ICON} />
            <span>{audioUnlocking ? "음소거 해제 중" : "음소거 해제"}</span>
          </ToolbarButton>
        )}
        <ToolbarButton
          onClick={onMediaClick}
          disabled={!mediaReady}
          className={mediaInserted ? "toolbar__icon--active" : undefined}
          description="내 기기의 플로피 및 CD 이미지 넣기"
          aria-label="디스크 이미지 관리"
          aria-haspopup="dialog"
        >
          <Disc3 {...ICON} />
        </ToolbarButton>
        <ToolbarButton onClick={onTextClick} disabled={!mediaReady}
          description="한글과 영문을 DOS에 입력" aria-label="DOS 문자 입력" aria-haspopup="dialog">
          <Languages {...ICON} />
        </ToolbarButton>
        <ToolbarButton
          onClick={onVkbToggle}
          className={vkbVisible ? "toolbar__icon--active" : undefined}
          description="가상 키보드 표시/숨기기"
          aria-pressed={vkbVisible}
          aria-label="가상 키보드 토글"
        >
          <Keyboard {...ICON} />
        </ToolbarButton>
        <ToolbarButton
          onClick={onOptionsClick}
          description="화면과 DOSBOX-R 설정"
          aria-label="설정 열기"
        >
          <Settings {...ICON} />
        </ToolbarButton>
        <span className="toolbar__sep" aria-hidden="true" />
        <ToolbarButton
          onClick={onAccountClick}
          description={user ? user + " · 계정 및 동기화" : "로그인 및 기기 간 저장"}
          aria-label="계정 및 동기화"
          aria-haspopup="dialog"
          className={user ? "toolbar__icon--active" : undefined}
        >
          {user ? <Cloud {...ICON} /> : <CircleUserRound {...ICON} />}
        </ToolbarButton>
        {hasUserState && (
          <ToolbarButton
            onClick={onUserDelete}
            description={user ? "계정 저장 데이터 삭제" : "이 브라우저의 저장 데이터 삭제"}
            aria-label={user ? "계정 저장 초기화" : "저장 상태 삭제"}
          >
            <Trash2 {...ICON} />
          </ToolbarButton>
        )}
        <ToolbarButton
          onClick={onUserSave}
          disabled={savingUserState}
          description={user ? user + " 계정에 변경 사항 저장" : "현재 변경 사항을 이 브라우저에 저장"}
          aria-label={user ? "계정에 저장" : "이 브라우저에 저장"}
          data-loading={savingUserState || undefined}
        >
          {savingUserState ? <LoaderCircle {...ICON} className="toolbar__spinner" /> : <Save {...ICON} />}
        </ToolbarButton>
        <span className="toolbar__sep" aria-hidden="true" />
        {isAdmin ? (
          <>
            <ToolbarButton
              onClick={onImportClick}
              description="ZIP을 업로드해 새 DOS 폴더로 등록"
              aria-label="ZIP 등록"
              aria-haspopup="dialog"
            >
              <Upload {...ICON} />
            </ToolbarButton>
            <ToolbarButton
              onClick={onFolderDeleteClick}
              description="서버의 DOS 폴더와 그 안의 파일 삭제"
              aria-label="DOS 폴더 삭제"
              aria-haspopup="dialog"
            >
              <FolderX {...ICON} />
            </ToolbarButton>
            <ToolbarButton
              onClick={onSave}
              disabled={saving}
              description="현재 변경 사항을 서버에 저장해 모두에게 적용"
              aria-label="서버에 저장"
              data-loading={saving || undefined}
            >
              {saving ? <LoaderCircle {...ICON} className="toolbar__spinner" /> : <HardDrive {...ICON} />}
            </ToolbarButton>
            <ToolbarButton
              onClick={onLogout}
              description="관리자 세션 종료"
              aria-label="관리자 로그아웃"
            >
              <Power {...ICON} />
            </ToolbarButton>
          </>
        ) : (
          <ToolbarButton
            onClick={onLoginClick}
            description="ZIP 등록과 서버 저장을 위한 관리자 로그인"
            aria-label="관리자 로그인"
          >
            <KeyRound {...ICON} />
          </ToolbarButton>
        )}
      </div>
    </header>
  );
}
