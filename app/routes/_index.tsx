import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import type { Route } from "./+types/_index";
import { getSession } from "../lib/auth.server";
import { bundleVersionFromEtag, getBundleEtag, getDosboxConfEtag } from "../lib/bundle";
import { DosFrame, type CommandInterface, type DosEmulator } from "../components/DosFrame";
import { Toolbar } from "../components/Toolbar";
import { LoginModal } from "../components/LoginModal";
import { ArchiveImportDialog } from "../components/ArchiveImportDialog";
import { DosFolderDeleteDialog } from "../components/DosFolderDeleteDialog";
import { VirtualKeyboard } from "../components/VirtualKeyboard";
import { resolutionById } from "../components/ResolutionPicker";
import { OptionsDialog } from "../components/OptionsDialog";
import { useVirtualKeyboard } from "../lib/use-virtual-keyboard";
import { useVisualViewportCssVars } from "../lib/use-visual-viewport";
import { useUserState } from "../lib/use-user-state";
import { clearUserState, writeUserState } from "../lib/user-state";
import { saveToServer } from "../lib/save";
import { useOptions } from "../lib/use-options";
import { CYCLES_STEP, CYCLES_MAX, CYCLES_MIN, clampCycles, cyclesReplay } from "../lib/cpu-cycles";
import { audioPromptRequired } from "../lib/audio-session";
import { useAudioSessionState } from "../lib/use-audio-session-state";
import { runAudioUnlockAttempt } from "../lib/audio-unlock-action";
import { restoreDosFocusAfterOptionsChange } from "../lib/options-dialog-focus";

export function meta(_: Route.MetaArgs) {
  return [{ title: "DosBox" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await getSession(request);
  const bundleVersion = bundleVersionFromEtag(await getBundleEtag());
  const configVersion = bundleVersionFromEtag(getDosboxConfEtag());
  return {
    isAdmin: Boolean(session.get("isAdmin")),
    bundleUrl: `/dos.zip?v=${encodeURIComponent(bundleVersion)}`,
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
  const cyclesAppliedRef = useRef(false);
  const resolution = resolutionById(options.resolutionId);
  const [vkbVisible, toggleVkb] = useVirtualKeyboard();
  const [hasUserStateValue, refreshHasUserState] = useUserState();

  const onReady = useCallback((ci: CommandInterface) => {
    ciRef.current = ci;
    setEmulatorReady(true);
    // Restore the saved cycles value by replaying cycleup/down from the baked
    // default (the shared bundle can't be re-baked per user). Runs once.
    //
    // DosFrame mounts only after useOptions has attempted localStorage
    // hydration, so this sees the user's saved cycles/resolution defaults.
    if (!cyclesAppliedRef.current) {
      cyclesAppliedRef.current = true;
      const { dir, count } = cyclesReplay(optionsRef.current.cycles);
      for (let i = 0; i < count; i++) {
        if (dir === "up") emulatorRef.current?.cyclesUp();
        else emulatorRef.current?.cyclesDown();
      }
    }
  }, []);

  const onEmulator = useCallback((emu: DosEmulator | null) => {
    emulatorGenerationRef.current += 1;
    emulatorRef.current = emu;
    setAudioUnlocking(false);
    setAudioStatus(null);
    if (!emu) {
      ciRef.current = null;
      setEmulatorReady(false);
      setAudioOutputReady(false);
    }
  }, []);

  useLayoutEffect(() => {
    optionsOpenRef.current = restoreDosFocusAfterOptionsChange(
      optionsOpenRef.current,
      showOptions,
      emulatorRef.current,
    );
  }, [showOptions]);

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
    emulatorRef.current?.cyclesUp();
    setOption("cycles", clampCycles(cur + CYCLES_STEP));
  }, [setOption]);

  const onCyclesDown = useCallback(() => {
    const cur = optionsRef.current.cycles;
    if (cur <= CYCLES_MIN) return;
    emulatorRef.current?.cyclesDown();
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

  const onUserSave = useCallback(async () => {
    const ci = ciRef.current;
    if (!ci) return;
    setSavingUserState(true);
    setStatus(null);
    try {
      const persisted = await ci.persist(true);
      const bytes = persisted instanceof Uint8Array ? persisted : null;
      if (!bytes || bytes.length === 0) {
        setStatus("변경 없음");
        return;
      }
      if (bytes.length > 3_500_000) {
        setStatus(`저장 실패: 용량 초과 (${(bytes.length / 1024 / 1024).toFixed(1)}MB)`);
        return;
      }
      try {
        writeUserState(bytes);
      } catch (err) {
        setStatus(err instanceof Error ? `저장 실패: ${err.message}` : "저장 실패");
        return;
      }
      refreshHasUserState();
      setStatus(`저장됨 (${(bytes.length / 1024).toFixed(0)}KB)`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingUserState(false);
    }
  }, [refreshHasUserState]);

  const onUserDelete = useCallback(() => {
    if (!window.confirm("저장된 상태를 삭제하고 처음부터 시작합니다. 진행할까요?")) return;
    clearUserState();
    window.location.reload();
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
        savingUserState={savingUserState}
        hasUserState={hasUserStateValue}
        onUserSave={onUserSave}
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
            bundleUrl={loaderData.bundleUrl}
            configUrl={loaderData.configUrl}
            onReady={onReady}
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
      {showOptions && (
        <OptionsDialog
          onClose={() => setShowOptions(false)}
          resolutionId={options.resolutionId}
          onResolutionChange={(id) => setOption("resolutionId", id)}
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
