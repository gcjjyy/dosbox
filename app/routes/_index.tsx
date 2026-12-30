import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Route } from "./+types/_index";
import { accountSummary } from "../lib/accounts.server";
import { changeAccount, fetchSlot, updateSlot, type AccountAction } from "../lib/account-client";
import { TextDialog } from "../components/TextDialog";
import { AccountDialog } from "../components/AccountDialog";
import { getSession } from "../lib/auth.server";
import { configVersionFromEtag, getDosboxConfEtag } from "../lib/dos-config";
import { DosFrame, type CommandInterface, type DosEmulator } from "../components/DosFrame";
import { Toolbar } from "../components/Toolbar";
import { LoginModal } from "../components/LoginModal";
import { ArchiveImportDialog } from "../components/ArchiveImportDialog";
import { DosFolderDeleteDialog } from "../components/DosFolderDeleteDialog";
import { VirtualKeyboard } from "../components/VirtualKeyboard";
import { resolutionById } from "../components/ResolutionPicker";
import { OptionsDialog, type Playback } from "../components/OptionsDialog";
import { MediaDialog, type MediaState } from "../components/MediaDialog";
import { useVirtualKeyboard } from "../lib/use-virtual-keyboard";
import { useVisualViewportCssVars } from "../lib/use-visual-viewport";
import { useAccountRevision } from "../lib/use-account-revision";
import { useUserState } from "../lib/use-user-state";
import { readUserState, clearUserState, hasUserState, writeUserState } from "../lib/user-state";
import { readOverlay } from "../lib/dos-overlay";
import { saveToServer } from "../lib/save";
import { useOptions } from "../lib/use-options";
import { DEFAULT_CYCLES, CYCLES_STEP, CYCLES_MAX, CYCLES_MIN, clampCycles } from "../lib/cpu-cycles";
import { audioPromptRequired } from "../lib/audio-session";
import { useAudioSessionState } from "../lib/use-audio-session-state";
import { runAudioUnlockAttempt } from "../lib/audio-unlock-action";
import { restoreDosFocusAfterOptionsChange } from "../lib/options-dialog-focus";

export function meta(_: Route.MetaArgs) {
  return [{ title: "DOSBOX-R" }];
}

export function headers() {
  return { "Cache-Control": "private, no-store" };
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await getSession(request);
  const account = accountSummary(request);
  const configVersion = configVersionFromEtag(getDosboxConfEtag());
  return {
    user: account?.name ?? null,
    view: account?.view ?? null,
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
  const { user, view } = loaderData;
  const [showAccount, setShowAccount] = useState(false);
  const [cloudSaved, setCloudSaved] = useState(false);
  const revision = useRef<string | null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [dosFolderDialog, setDosFolderDialog] = useState<"import" | "delete" | null>(null);
  const [playback, setPlayback] = useState<Playback>("normal");
  const [mapping, setMapping] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [showText, setShowText] = useState(false);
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
    emu?.setVolume(optionsRef.current.volume);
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
      showOptions || showMedia || showAccount || showText,
      emulatorRef.current,
    );
  }, [showOptions, showMedia, showAccount, showText]);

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

  const shortcuts = useMemo(() => ({
    settings: () => setShowOptions(true),
    media: () => setShowMedia(true),
    cycles: (step: -1 | 0 | 1) => {
      if (step === 1) onCyclesUp();
      else if (step === -1) onCyclesDown();
      else {
        emulatorRef.current?.setCycles(DEFAULT_CYCLES);
        setOption("cycles", DEFAULT_CYCLES);
      }
    },
  }), [onCyclesDown, onCyclesUp, setOption]);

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
        "기존 개인 저장 내용을 포함한 모든 변경 사항을 공용 드라이브에 반영합니다.",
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
  const saveFailure = useRef<string | null>(null);
  const emptySlot = useRef<string | null>(null);
  const restoreFailed = useRef(false);
  const accountState = useAccountRevision(view, revision, saveQueue, resetting);
  const loadSave = useCallback(async (signal: AbortSignal) => {
    if (!user || !view) return readUserState();
    const { bytes, tag } = await fetchSlot(user, view, signal);
    signal.throwIfAborted();
    revision.current = tag;
    emptySlot.current = bytes ? null : tag;
    setCloudSaved(!!bytes);
    return bytes;
  }, [user, view]);
  const onRestoreError = useCallback(() => {
    restoreFailed.current = true;
    setStatus("저장 데이터를 불러오지 못했습니다. 원본 보호를 위해 저장을 중지했습니다. 새로고침해 주세요.");
  }, []);
  const savePersonal = useCallback((automatic: boolean) => {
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
      if (ci !== ciRef.current) return;
      const bytes = await ci.persist(true);
      if (ci !== ciRef.current) return;
      if (user) {
        const data = bytes instanceof Uint8Array && bytes.length ? bytes : null;
        revision.current = await updateSlot(revision.current, data);
        emptySlot.current = data ? null : revision.current;
        setCloudSaved(!!data);
        if (!automatic) setStatus("계정에 저장됨 (" + Math.ceil((data?.length ?? 0) / 1024) + " KB)");
        return;
      }
      if (!(bytes instanceof Uint8Array) || !bytes.length) {
        // The user may have deleted the last overlay-only file.
        if (await hasUserState()) await clearUserState();
        if (!automatic) setStatus("변경 없음");
      } else {
        await writeUserState(bytes);
        if (!automatic) setStatus(`저장됨 (${Math.ceil(bytes.length / 1024)}KB)`);
      }
      refreshHasUserState();
    }).then(() => {
      saveFailure.current = null;
    }).catch(err => {
      saveFailure.current = `저장 실패: ${err instanceof Error ? err.message : String(err)}`;
      setStatus(saveFailure.current);
    }).finally(() => {
      if (!automatic) setSavingUserState(false);
    });
  }, [user, refreshHasUserState]);

  const onDriveChange = useCallback(() => {
    if (optionsRef.current.autoSave) savePersonal(true);
  }, [savePersonal]);

  const onUserDelete = useCallback(async () => {
    if (!window.confirm(user
      ? "모든 기기에서 계정 저장 데이터를 삭제하고 처음부터 시작합니다. 진행할까요?"
      : "저장된 상태를 삭제하고 처음부터 시작합니다. 진행할까요?")) return;
    resetting.current = true;
    try {
      await saveQueue.current;
      if (user) await updateSlot(revision.current, null);
      else await clearUserState();
      window.location.reload();
    } catch (error) {
      resetting.current = false;
      setStatus(`삭제 실패: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [user]);

  async function restartAfter(action: () => Promise<void>, message: string) {
    if (!window.confirm(message + "\nDOS를 다시 시작합니다. 저장하지 않은 변경 사항과 삽입된 디스크는 사라집니다.")) return;
    resetting.current = true;
    try {
      await saveQueue.current;
      if (saveFailure.current && !window.confirm(saveFailure.current + "\n저장되지 않은 변경을 버리고 진행할까요?")) {
        resetting.current = false;
        return;
      }
      await action();
      window.location.reload();
    } catch (error) {
      resetting.current = false;
      throw error;
    }
  }

  function switchAccount(action: AccountAction, name?: string, password?: string) {
    const message = action === "delete" ? "계정과 모든 저장 데이터를 영구 삭제할까요?"
      : action === "logout" ? "로그아웃하고 브라우저 저장으로 돌아갈까요?"
      : "계정 저장으로 전환할까요? 기존 브라우저 저장은 유지됩니다.";
    return restartAfter(() => changeAccount(action, view, name, password), message);
  }

  async function backupChanges() {
    const data = await ciRef.current?.persist(true);
    if (!(data instanceof Uint8Array) || !data.length) throw new Error("백업할 내용이 없습니다.");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: "application/zip" }));
    link.download = "dosbox-r-save.zip";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  function importLocalSave() {
    const expected = emptySlot.current;
    return restartAfter(async () => {
      if (!user || !expected || expected !== emptySlot.current || restoreFailed.current) {
        throw new Error("빈 계정에만 가져올 수 있습니다.");
      }
      const data = await readUserState();
      if (!data?.length) throw new Error("이 브라우저에 저장된 내용이 없습니다.");
      readOverlay(data);
      await updateSlot(expected, data);
    }, "이 브라우저의 기존 저장 내용을 계정에 복사할까요?");
  }

  const logout = useCallback(async () => {
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    window.location.reload();
  }, []);

  if (accountState === "signed-out") {
    return (
      <main className="grid min-h-dvh place-items-center p-4">
        <section className="opt-dialog" role="alert">
          <h1 className="opt-header">DOSBOX-R</h1>
          <p className="media-intro">로그인이 종료되었거나 계정이 바뀌었습니다.</p>
          <div className="media-controls">
            <button className="media-insert" onClick={() => window.location.reload()}>새로고침</button>
          </div>
        </section>
      </main>
    );
  }
  const notice = accountState === "newer" && !status?.includes("실패")
    ? "계정 저장 버전이 바뀌었습니다. 현재 변경을 백업한 뒤 새로고침해 주세요."
    : status;
  return (
    <div className={`app-shell${vkbVisible ? " app-shell--keyboard" : ""}`}>
      <Toolbar
        user={user}
        onAccountClick={() => setShowAccount(true)}
        isAdmin={loaderData.isAdmin}
        saving={saving}
        vkbVisible={vkbVisible}
        onVkbToggle={toggleVkb}
        onOptionsClick={() => setShowOptions(true)}
        onTextClick={() => setShowText(true)}
        onMediaClick={() => setShowMedia(true)}
        mediaReady={emulatorReady}
        onAudioEnable={showAudioPrompt ? onAudioEnable : undefined}
        audioUnlocking={audioUnlocking}
        mediaInserted={Object.keys(media).length > 0}
        savingUserState={savingUserState}
        hasUserState={user ? cloudSaved : hasUserStateValue}
        onUserSave={() => savePersonal(false)}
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
            audioBufferMs={options.audioBufferMs}
            shortcuts={shortcuts}
            gamePort={options.gamePort}
            autofire={options.autofire}
            autoBoxDraw={options.autoBoxDraw}
            codePage={options.codePage}
            loadSave={loadSave}
            onReady={onReady}
            onDriveChange={onDriveChange}
            onRestoreError={onRestoreError}
            onEmulator={onEmulator}
            onAudioState={onAudioState}
            onAudioError={onAudioError}
            width={resolution.width}
            height={resolution.height}
            vAlign={options.canvasVAlign}
          />
        )}
        {(notice || audioStatus) && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded bg-black/80 px-3 py-1 text-xs">
            {notice && <p role="status">{notice}</p>}
            {audioStatus && <p>{audioStatus}</p>}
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
      {showText && (
        <TextDialog korean={options.codePage === 949} onClose={() => setShowText(false)}
          onText={text => emulatorRef.current?.typeText(text)} />
      )}
      {showAccount && (
        <AccountDialog user={user} onClose={() => setShowAccount(false)}
          canImport={emulatorReady && !cloudSaved && hasUserStateValue && !restoreFailed.current}
          onAccount={switchAccount} onBackup={backupChanges} onImport={importLocalSave} />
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
          onCapture={() => emulatorRef.current?.downloadScreenshot().catch(error => setStatus(error.message))}
          playback={playback}
          onPlayback={mode => {
            if (!emulatorReady) return;
            emulatorRef.current?.setPlayback(mode);
            setPlayback(mode);
          }}
          mapping={mapping}
          onMap={async file => {
            try {
              if (file && file.size > 512 * 1024) throw new Error("키 설정 파일은 최대 512 KiB입니다.");
              const result = emulatorRef.current?.applyMapper(file ? await file.text() : null);
              if (!result) throw new Error("아직 DOS가 준비되지 않았습니다.");
              setMapping(file ? file.name + " · 키 " + result.count + "개 적용 · 경고 " + result.skipped + "개" : "");
            } catch (err) { setMapping(err instanceof Error ? err.message : String(err)); }
          }}
          account={!!user}
          codePage={options.codePage}
          autoBoxDraw={options.autoBoxDraw}
          onBoxChange={enabled => setOption("autoBoxDraw", enabled)}
          onCodePage={page => {
            // CHCP in DOS may have changed the active code page.
            if (page === options.codePage) emulatorRef.current?.setCodePage(page);
            else setOption("codePage", page);
          }}
          autoSave={options.autoSave}
          onAutoSaveChange={(value) => setOption("autoSave", value)}
          onRefreshDrive={() => emulatorRef.current?.refreshDrive()}
          cycles={options.cycles}
          onCyclesUp={onCyclesUp}
          onCyclesDown={onCyclesDown}
          canvasVAlign={options.canvasVAlign}
          onCanvasVAlignChange={(v) => setOption("canvasVAlign", v)}
          volume={options.volume}
          audioBufferMs={options.audioBufferMs}
          onAudioBuffer={ms => setOption("audioBufferMs", ms)}
          onVolume={value => {
            setOption("volume", value);
            emulatorRef.current?.setVolume(value);
          }}
          gamePort={options.gamePort}
          onGamePort={value => setOption("gamePort", value)}
          autofire={options.autofire}
          onAutofire={enabled => setOption("autofire", enabled)}
          keyboardOpacity={options.keyboardOpacity}
          onKeyboardOpacityChange={(v) => setOption("keyboardOpacity", v)}
        />
      )}
    </div>
  );
}
