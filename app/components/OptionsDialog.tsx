import { Minus, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ResolutionPicker, type ResolutionId } from "./ResolutionPicker";
import { CYCLES_MIN, CYCLES_MAX } from "../lib/cpu-cycles";
import type { CanvasVAlign } from "../lib/options";

export interface OptionsDialogProps {
  onClose: () => void;
  resolutionId: ResolutionId;
  onResolutionChange: (id: ResolutionId) => void;
  autoSave: boolean;
  onAutoSaveChange: (value: boolean) => void;
  onRefreshDrive: () => void;
  cycles: number;
  onCyclesUp: () => void;
  onCyclesDown: () => void;
  canvasVAlign: CanvasVAlign;
  onCanvasVAlignChange: (v: CanvasVAlign) => void;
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
  autoSave,
  onAutoSaveChange,
  onRefreshDrive,
  cycles,
  onCyclesUp,
  onCyclesDown,
  canvasVAlign,
  onCanvasVAlignChange,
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
          <span className="opt-label">이 브라우저에 자동 저장</span>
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
        <footer className="opt-engine">
          <span>DOSBox-R</span>
          <a href="/dosbox-r/SOURCE.txt" target="_blank" rel="noreferrer">엔진 정보</a>
          <a href="/dosbox-r/dosbox-r-core-source.tar.gz" download>소스 코드</a>
        </footer>
      </div>
    </div>
  );
}
