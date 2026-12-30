import { version } from "../../package.json";

export type BootPhase = "wait" | "runtime" | "boot";

const PHASE_LABEL: Record<BootPhase, string> = {
  wait: "에뮬레이터 준비 중",
  runtime: "DOSBox-R 불러오는 중",
  boot: "C 드라이브 연결 중",
};

export function BootScreen({
  visible,
  progress,
  phase,
  message,
}: {
  visible: boolean;
  progress: number;
  phase: BootPhase;
  message?: string | null;
}) {
  const clamped = Math.max(0, Math.min(1, progress));
  const pct = clamped >= 1 ? 100 : Math.max(0, Math.min(99, Math.floor(clamped * 100)));

  return (
    <div
      className={`boot-overlay pointer-events-none fixed inset-0 z-[9999] grid place-items-center ${visible ? "" : "boot-overlay--out"}`}
      aria-hidden={!visible}
    >
      <div className="boot-stack">
        <img className="boot-icon" src="/favicon-96x96.png" width={64} height={64} alt="" aria-hidden="true" />
        <div className="boot-progress" role="progressbar" aria-label="Loading" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="boot-progress__track">
            <div className="boot-progress__fill" style={{ width: `${pct}%` }} />
            <span className="boot-progress__pct">{pct}%</span>
          </div>
        </div>

        <div className="boot-text">
          <p className="boot-wordmark">
            <span className="boot-wordmark__name">DOSBOX</span>
            <span className="boot-wordmark__cursor" aria-hidden="true">_</span>
          </p>
          <p className="boot-status" key={message ?? phase}>{message ?? PHASE_LABEL[phase]}</p>
        </div>
      </div>

      <div className="boot-footer">
        <span className="boot-footer__dot" />
        <span>v{version}</span>
      </div>
    </div>
  );
}
