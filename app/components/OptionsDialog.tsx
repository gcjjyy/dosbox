import { Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ResolutionPicker, type ResolutionId } from "./ResolutionPicker";
import { CYCLES_MIN, CYCLES_MAX } from "../lib/cpu-cycles";
import { GAME_PORTS, type GamePort, type AudioBufferMs, type CanvasVAlign } from "../lib/options";

export type Playback = "normal" | "paused" | "fast";

export interface OptionsDialogProps {
  playback: Playback;
  onPlayback: (mode: Playback) => void;
  mapping: string;
  onMap: (file: File | null) => Promise<void>;
  onClose: () => void;
  resolutionId: ResolutionId;
  onResolutionChange: (id: ResolutionId) => void;
  onCapture: () => void;
  account: boolean;
  codePage: 437 | 949;
  autoBoxDraw: boolean;
  onBoxChange: (value: boolean) => void;
  onCodePage: (value: 437 | 949) => void;
  autoSave: boolean;
  onAutoSaveChange: (value: boolean) => void;
  onRefreshDrive: () => void;
  cycles: number;
  onCyclesUp: () => void;
  onCyclesDown: () => void;
  canvasVAlign: CanvasVAlign;
  onCanvasVAlignChange: (v: CanvasVAlign) => void;
  audioBufferMs: AudioBufferMs;
  onAudioBuffer: (ms: AudioBufferMs) => void;
  volume: number;
  onVolume: (level: number) => void;
  gamePort: GamePort;
  onGamePort: (port: GamePort) => void;
  autofire: boolean;
  onAutofire: (enabled: boolean) => void;
  keyboardOpacity: number;
  onKeyboardOpacityChange: (v: number) => void;
}

const VALIGN_OPTS: { id: CanvasVAlign; label: string }[] = [
  { id: "top", label: "위" },
  { id: "middle", label: "중간" },
  { id: "bottom", label: "아래" },
];

const STEP_ICON = { size: 12, strokeWidth: 1.75, "aria-hidden": true } as const;

export function OptionsDialog({
  onClose,
  resolutionId,
  onResolutionChange,
  onCapture, account, codePage, onCodePage, autoBoxDraw, onBoxChange,
  playback, onPlayback, mapping, onMap,
  autoSave,
  onAutoSaveChange,
  onRefreshDrive,
  cycles,
  onCyclesUp,
  onCyclesDown,
  canvasVAlign,
  onCanvasVAlignChange,
  volume, onVolume, audioBufferMs, onAudioBuffer, gamePort, onGamePort, autofire, onAutofire,
  keyboardOpacity,
  onKeyboardOpacityChange,
}: OptionsDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [refreshed, setRefreshed] = useState(false);

  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="opt-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="opt-dialog"
        role="dialog"
        aria-label="설정"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="opt-header">
          <span className="opt-title">설정</span>
          <button type="button" className="opt-close" onClick={onClose} aria-label="닫기">
            <X size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>

        <div className="opt-row">
          <span className="opt-label">해상도</span>
          <ResolutionPicker value={resolutionId} onChange={onResolutionChange} />
        </div>

        <div className="opt-row">
          <span className="opt-label">CPU 속도</span>
          <div className="opt-stepper">
            <button
              type="button"
              className="opt-step-btn"
              onClick={onCyclesDown}
              disabled={cycles <= CYCLES_MIN}
              aria-label="CPU 속도 낮추기"
            >
              <Minus {...STEP_ICON} />
            </button>
            <span className="opt-stepper-value" aria-live="polite">
              {cycles.toLocaleString()}
            </span>
            <button
              type="button"
              className="opt-step-btn"
              onClick={onCyclesUp}
              disabled={cycles >= CYCLES_MAX}
              aria-label="CPU 속도 높이기"
            >
              <Plus {...STEP_ICON} />
            </button>
          </div>
        </div>

        <div className="opt-row">
          <span className="opt-label">음량</span>
          <div className="opt-range-wrap">
            <input className="opt-range" type="range" min={0} max={100}
              aria-label="음량" value={Math.round(volume * 100)}
              onChange={e => onVolume(e.currentTarget.valueAsNumber / 100)} />
            <span className="opt-range-val">{Math.round(volume * 100)}%</span>
          </div>
        </div>
        <div className="opt-row">
          <label className="opt-label" htmlFor="audio-buffer">소리 버퍼</label>
          <select id="audio-buffer" className="opt-port" value={audioBufferMs} aria-describedby="buffer-help"
            onChange={e => onAudioBuffer(Number(e.currentTarget.value) as AudioBufferMs)}>
            <option value={25}>기본 · 25 ms</option>
            <option value={75}>넉넉하게 · 75 ms</option>
            <option value={100}>최대 · 100 ms</option>
          </select>
        </div>
        <p className="opt-drive-info" id="buffer-help">
          소리가 끊기면 버퍼를 늘려 보세요. 다음 부팅부터 소리가 조금 늦게 나옵니다.
        </p>
        <div className="opt-row">
          <span className="opt-label">화면 세로 위치</span>
          <div className="opt-seg" role="group" aria-label="화면 세로 위치">
            {VALIGN_OPTS.map((o) => (
              <button
                key={o.id}
                type="button"
                className={`opt-seg-btn${canvasVAlign === o.id ? " opt-seg-btn--active" : ""}`}
                onClick={() => onCanvasVAlignChange(o.id)}
                aria-pressed={canvasVAlign === o.id}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="opt-row">
          <span className="opt-label">{account ? "계정에 자동 저장" : "이 브라우저에 자동 저장"}</span>
          <div className="opt-seg" role="group" aria-label="자동 저장">
            {[false, true].map(value => (
              <button
                key={String(value)}
                type="button"
                className={`opt-seg-btn${autoSave === value ? " opt-seg-btn--active" : ""}`}
                aria-pressed={autoSave === value}
                onClick={() => onAutoSaveChange(value)}
              >{value ? "켬" : "끔"}</button>
            ))}
          </div>
        </div>

        <div className="opt-row">
          <span className="opt-label">DOS 문자셋</span>
          <div className="opt-seg" role="group" aria-label="DOS 문자셋">
            {([949, 437] as const).map(page => (
              <button type="button" key={page}
                className={codePage === page ? "opt-seg-btn opt-seg-btn--active" : "opt-seg-btn"}
                aria-pressed={codePage === page} onClick={() => onCodePage(page)}>
                {page === 949 ? "한글 949" : "영문 437"}
              </button>
            ))}
          </div>
        </div>
        <div className="opt-row">
          <span className="opt-label">키보드 투명도</span>
          <div className="opt-range-wrap">
            <input
              className="opt-range"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={keyboardOpacity}
              onChange={(e) => onKeyboardOpacityChange(Number(e.target.value))}
              aria-label="키보드 투명도"
            />
            <span className="opt-range-val">{Math.round(keyboardOpacity * 100)}%</span>
          </div>
        </div>
        <div className="opt-row opt-row--last">
          <span className="opt-label">C 드라이브</span>
          <div className="opt-seg">
            <button
              type="button"
              className="opt-seg-btn"
              onClick={() => { onRefreshDrive(); setRefreshed(true); }}
            >목록 새로고침</button>
          </div>
        </div>
        <p role="status" className="opt-drive-info">
          {refreshed
            ? "DOS에서 폴더를 다시 열면 서버 변경 사항이 표시됩니다."
            : "서버 변경 사항은 최대 5초 뒤에 폴더를 다시 열면 표시됩니다."}
        </p>
        <details className="opt-extra">
          <summary>실행 속도, 테두리, 게임패드 및 키 매핑</summary>
          <div className="opt-row">
            <label className="opt-label" htmlFor="game-port">게임패드</label>
            <select id="game-port" className="opt-port" value={gamePort}
              onChange={e => onGamePort(e.currentTarget.value as GamePort)}>
              {Object.entries(GAME_PORTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
          {gamePort !== "none" && gamePort !== "ch" && (
            <label className="opt-row">
              <span className="opt-label">버튼 자동 연사</span>
              <input type="checkbox" checked={autofire} onChange={e => onAutofire(e.currentTarget.checked)} />
            </label>
          )}
          <p className="opt-drive-info">게임패드 설정은 다음 부팅부터 적용됩니다.</p>
          {codePage === 949 && (
            <div className="opt-row">
              <span className="opt-label">CP437 테두리 자동 감지</span>
              <div className="opt-seg" role="group" aria-label="테두리 자동 감지">
                {[false, true].map(value => (
                  <button type="button" key={String(value)} aria-pressed={autoBoxDraw === value}
                    className={autoBoxDraw === value ? "opt-seg-btn opt-seg-btn--active" : "opt-seg-btn"}
                    onClick={() => onBoxChange(value)}>{value ? "사용" : "해제"}</button>
                ))}
              </div>
            </div>
          )}
          <div className="opt-row">
            <span className="opt-label">실행</span>
            <div className="opt-seg" role="group" aria-label="실행">
              {(["paused", "normal", "fast"] as const).map(mode => (
                <button type="button" key={mode} aria-pressed={playback === mode}
                  className={playback === mode ? "opt-seg-btn opt-seg-btn--active" : "opt-seg-btn"}
                  onClick={() => onPlayback(mode)}>
                  {{ paused: "일시 정지", normal: "보통", fast: "빠르게" }[mode]}
                </button>
              ))}
            </div>
          </div>
          <div className="opt-row">
            <span className="opt-label">DOSBox-X 키 매핑</span>
            <input type="file" accept=".map" id="mapper" hidden onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onMap(file);
            }} />
            <div className="opt-seg">
              <button type="button" className="opt-seg-btn" onClick={() => document.getElementById("mapper")?.click()}>.map 열기</button>
              <button type="button" className="opt-seg-btn" onClick={() => void onMap(null)}>초기화</button>
            </div>
          </div>
          <p className="opt-drive-info" role="status">{mapping || "이 탭에서만 물리 키보드의 단일 키 매핑을 적용합니다."}</p>
        </details>
        <footer className="opt-engine">
          <button type="button" className="opt-seg-btn" onClick={onCapture}>PNG 캡처</button>
          <a href="/dosbox-r/SOURCE.txt" target="_blank" rel="noreferrer">엔진 정보</a>
          <a href="/dosbox-r/dosbox-r-core-source.tar.gz" download>소스 코드</a>
        </footer>
      </div>
    </div>
  );
}
