import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import type { Route } from "./+types/_index";
import { getSession } from "../lib/auth.server";
import { configVersionFromEtag, getDosboxConfEtag } from "../lib/dos-config";
import { DosFrame, type CommandInterface, type DosEmulator } from "../components/DosFrame";
import { Toolbar } from "../components/Toolbar";
import { LoginModal } from "../components/LoginModal";
import { ArchiveImportDialog } from "../components/ArchiveImportDialog";
import { DosFolderDeleteDialog } from "../components/DosFolderDeleteDialog";
import { VirtualKeyboard } from "../components/VirtualKeyboard";
import { resolutionById } from "../components/ResolutionPicker";
import { OptionsDialog } from "../components/OptionsDialog";
import { MediaDialog, type MediaState } from "../components/MediaDialog";
import { useVirtualKeyboard } from "../lib/use-virtual-keyboard";
import { useVisualViewportCssVars } from "../lib/use-visual-viewport";
import { useUserState } from "../lib/use-user-state";
import { clearUserState, hasUserState, writeUserState } from "../lib/user-state";
import { readOverlay } from "../lib/dos-overlay";
import { saveToServer } from "../lib/save";
import { useOptions } from "../lib/use-options";
import { CYCLES_STEP, CYCLES_MAX, CYCLES_MIN, clampCycles } from "../lib/cpu-cycles";
import { audioPromptRequired } from "../lib/audio-session";
import { useAudioSessionState } from "../lib/use-audio-session-state";
import { runAudioUnlockAttempt } from "../lib/audio-unlock-action";
import { restoreDosFocusAfterOptionsChange } from "../lib/options-dialog-focus";

export function meta(_: Route.MetaArgs) {
  return [{ title: "DOSBOX-R" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await getSession(request);
  const configVersion = configVersionFromEtag(getDosboxConfEtag());
  return {
    isAdmin: Boolean(session.get("isAdmin")),
    driveUrl: "/api/dos/fs",
    configUrl: `/dosbox.conf?v=${encodeURIComponent(configVersion)}`,
  };
}

export default function Index({ loaderData }: Route.ComponentProps) {
  useVisualViewportCssVars();

  const ciRef = useRef<CommandInterface | null>(null);
  const emulatorRef = useRef<DosEmulator | null>(null);
  const emulatorGenerationRef = useRef(0);
  const audioState = useAudioSessionState();
  const [showLogin, setShowLogin] = useState(false);
  const [dosFolderDialog, setDosFolderDialog] = useState<"import" | "delete" | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [media, setMedia] = useState<MediaState>({});
  const optionsOpenRef = useRef(showOptions);
  const [saving, setSaving] = useState(false);
  const [savingUserState, setSavingUserState] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);
  const [emulatorReady, setEmulatorReady] = useState(false);
  const [audioOutputReady, setAudioOutputReady] = useState(false);
  const [audioUnlocking, setAudioUnlocking] = useState(false);
  const [options, setOption, optionsReady] = useOptions();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const resolution = resolutionById(options.resolutionId);
  const [vkbVisible, toggleVkb] = useVirtualKeyboard();
  const [hasUserStateValue, refreshHasUserState] = useUserState();

  const onReady = useCallback((ci: CommandInterface) => {
    ciRef.current = ci;
    setEmulatorReady(true);
    emulatorRef.current?.setCycles(optionsRef.current.cycles);
  }, []);

  const onEmulator = useCallback((emu: DosEmulator | null) => {
    emulatorGenerationRef.current += 1;
    emulatorRef.current = emu;
    setAudioUnlocking(false);
    setAudioStatus(null);
    if (!emu) {
      setShowMedia(false);
      setMedia({});
      ciRef.current = null;
      setEmulatorReady(false);
      setAudioOutputReady(false);
    }
  }, []);

  useLayoutEffect(() => {
    optionsOpenRef.current = restoreDosFocusAfterOptionsChange(
      optionsOpenRef.current,
      showOptions || showMedia,
      emulatorRef.current,
    );
  }, [showOptions, showMedia]);

  const onAudioEnable = useCallback(async () => {
    const emu = emulatorRef.current;
    if (!emu) return;
    const generation = emulatorGenerationRef.current;
    await runAudioUnlockAttempt({
      emulator: emu,
      generation,
      isCurrent: (candidate, attemptGeneration) => (
        emulatorRef.current === candidate
        && emulatorGenerationRef.current === attemptGeneration
      ),
      setUnlocking: setAudioUnlocking,
      setStatus: setAudioStatus,
    });
  }, []);

  const onAudioState = useCallback((ready: boolean) => {
    setAudioOutputReady(ready);
    if (ready) setAudioStatus(null);
  }, []);

  const onAudioError = useCallback((message: string) => {
    setAudioStatus(message);
  }, []);

  const showAudioPrompt = audioPromptRequired(emulatorReady, audioOutputReady, audioState);

  const onVkbKeyDown = useCallback((code: number) => {
    emulatorRef.current?.sendKeyDown(code);
  }, []);

  const onVkbKeyUp = useCallback((code: number) => {
    emulatorRef.current?.sendKeyUp(code);
  }, []);

  const onCyclesUp = useCallback(() => {
    const cur = optionsRef.current.cycles;
    if (cur >= CYCLES_MAX) return;
    emulatorRef.current?.setCycles(clampCycles(cur + CYCLES_STEP));
    setOption("cycles", clampCycles(cur + CYCLES_STEP));
  }, [setOption]);

  const onCyclesDown = useCallback(() => {
    const cur = optionsRef.current.cycles;
    if (cur <= CYCLES_MIN) return;
    emulatorRef.current?.setCycles(clampCycles(cur - CYCLES_STEP));
    setOption("cycles", clampCycles(cur - CYCLES_STEP));
  }, [setOption]);

  const checkAndSave = useCallback(async () => {
    const ci = ciRef.current;
    if (!ci) return;
    setSaving(true);
    setStatus(null);
    try {
      const persisted = await ci.persist(true);
      const bytes = persisted instanceof Uint8Array ? persisted : null;
      if (!bytes || bytes.length === 0) {
        setStatus("변경 없음");
        return;
      }
      const { files, directories, deleted } = readOverlay(bytes);
      const changes = [
        ...deleted.map(path => `삭제  ${path}`),
        ...files.map(file => `쓰기  ${file.path}`),
        ...directories.map(path => `폴더  ${path}`),
      ];
      const summary = `파일 ${files.length}개 쓰기, 폴더 ${directories.length}개 생성, ${deleted.length}개 삭제`;
      if (!window.confirm([
        "이 브라우저에 저장해 둔 변경까지 공용 드라이브에 반영합니다.",
        "서버에서 갱신된 파일도 덮어쓸 수 있습니다. 계속할까요?",
        summary, "", ...changes.slice(0, 16),
        ...(changes.length > 16 ? [`외 ${changes.length - 16}개`] : []),
      ].join("\n"))) return;
      const result = await saveToServer(bytes);
      if (result.applied.length === 0 && result.failed.length === 0) {
        setStatus("변경 없음");
        return;
      }
      const failedNote = result.failed.length > 0 ? ` (${result.failed.length}개 실패)` : "";
      setStatus(`${result.applied.length}개 저장됨${failedNote}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, []);

  // Serialize saves and resets. A reset must always win over an earlier
  // snapshot that is still being compressed or written to browser storage.
  const saveQueue = useRef(Promise.resolve());
  const resetting = useRef(false);
  const restoreFailed = useRef(false);
  const onRestoreError = useCallback(() => {
    restoreFailed.current = true;
    setStatus("저장 데이터를 불러오지 못했습니다. 원본 보호를 위해 브라우저 저장을 중지했습니다.");
  }, []);
  const saveLocally = useCallback((automatic: boolean) => {
    const ci = ciRef.current;
    if (!ci || resetting.current) return;
    if (restoreFailed.current) {
      setStatus("기존 저장 데이터를 보호하고 있습니다. 새로고침 후 다시 시도해 주세요.");
      return;
    }
    if (!automatic) {
      setSavingUserState(true);
      setStatus(null);
    }
    saveQueue.current = saveQueue.current.then(async () => {
      if (ci !== ciRef.current || resetting.current) return;
      const bytes = await ci.persist(true);
      if (ci !== ciRef.current || resetting.current) return;
      if (!(bytes instanceof Uint8Array) || !bytes.length) {
        // The user may have deleted the last overlay-only file.
        if (await hasUserState()) await clearUserState();
        if (!automatic) setStatus("변경 없음");
      } else {
        await writeUserState(bytes);
        if (!automatic) setStatus(`저장됨 (${Math.ceil(bytes.length / 1024)}KB)`);
      }
      refreshHasUserState();
    }).catch(err => {
      setStatus(`저장 실패: ${err instanceof Error ? err.message : String(err)}`);
    }).finally(() => {
      if (!automatic) setSavingUserState(false);
    });
  }, [refreshHasUserState]);

  const onDriveChange = useCallback(() => {
    if (optionsRef.current.autoSave) saveLocally(true);
  }, [saveLocally]);

  const onUserDelete = useCallback(async () => {
    if (!window.confirm("저장된 상태를 삭제하고 처음부터 시작합니다. 진행할까요?")) return;
    resetting.current = true;
    try {
      await saveQueue.current;
      await clearUserState();
      window.location.reload();
    } catch (error) {
      resetting.current = false;
      setStatus(`삭제 실패: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    window.location.reload();
  }, []);

  return (
    <div className={`app-shell${vkbVisible ? " app-shell--keyboard" : ""}`}>
      <Toolbar
        isAdmin={loaderData.isAdmin}
        saving={saving}
        vkbVisible={vkbVisible}
        onVkbToggle={toggleVkb}
        onOptionsClick={() => setShowOptions(true)}
        onMediaClick={() => setShowMedia(true)}
        mediaReady={emulatorReady}
        mediaInserted={Object.keys(media).length > 0}
        savingUserState={savingUserState}
        hasUserState={hasUserStateValue}
        onUserSave={() => saveLocally(false)}
        onUserDelete={onUserDelete}
        onLoginClick={() => setShowLogin(true)}
        onLogout={logout}
        onSave={checkAndSave}
        onImportClick={() => setDosFolderDialog("import")}
        onFolderDeleteClick={() => setDosFolderDialog("delete")}
      />
      <main className="app-main">
        {optionsReady && (
          <DosFrame
            driveUrl={loaderData.driveUrl}
            configUrl={loaderData.configUrl}
            onReady={onReady}
            onDriveChange={onDriveChange}
            onRestoreError={onRestoreError}
            onEmulator={onEmulator}
            onAudioState={onAudioState}
            onAudioError={onAudioError}
            width={resolution.width}
            height={resolution.height}
            vAlign={options.canvasVAlign}
            canvasOverlay={showAudioPrompt ? (
              <button
                type="button"
                className="audio-unlock__button"
                onClick={onAudioEnable}
                disabled={audioUnlocking}
              >
                <Volume2 size={18} strokeWidth={1.8} aria-hidden="true" />
                <span>{audioUnlocking ? "음소거 해제 중" : "탭하여 음소거 해제"}</span>
              </button>
            ) : null}
          />
        )}
        {(audioStatus ?? status) && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded bg-black/80 px-3 py-1 text-xs">
            {audioStatus ?? status}
          </div>
        )}
      </main>
      {vkbVisible && (
        <VirtualKeyboard
          onKeyDown={onVkbKeyDown}
          onKeyUp={onVkbKeyUp}
          onHide={() => { if (vkbVisible) toggleVkb(); }}
          bgOpacity={options.keyboardOpacity}
        />
      )}
      {showLogin && (
        <LoginModal
          onClose={() => setShowLogin(false)}
          onSuccess={() => window.location.reload()}
        />
      )}
      {loaderData.isAdmin && dosFolderDialog === "import" && <ArchiveImportDialog onClose={() => setDosFolderDialog(null)} />}
      {loaderData.isAdmin && dosFolderDialog === "delete" && <DosFolderDeleteDialog onClose={() => setDosFolderDialog(null)} />}
      {showMedia && emulatorRef.current && (
        <MediaDialog
          emulator={emulatorRef.current}
          media={media}
          onChange={setMedia}
          onClose={() => setShowMedia(false)}
        />
      )}
      {showOptions && (
        <OptionsDialog
          onClose={() => setShowOptions(false)}
          resolutionId={options.resolutionId}
          onResolutionChange={(id) => setOption("resolutionId", id)}
          autoSave={options.autoSave}
          onAutoSaveChange={(value) => setOption("autoSave", value)}
          onRefreshDrive={() => emulatorRef.current?.refreshDrive()}
          cycles={options.cycles}
          onCyclesUp={onCyclesUp}
          onCyclesDown={onCyclesDown}
          canvasVAlign={options.canvasVAlign}
          onCanvasVAlignChange={(v) => setOption("canvasVAlign", v)}
          keyboardOpacity={options.keyboardOpacity}
          onKeyboardOpacityChange={(v) => setOption("keyboardOpacity", v)}
        />
      )}
    </div>
  );
}
