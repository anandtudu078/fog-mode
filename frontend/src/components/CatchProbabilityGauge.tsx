import type { TripEvaluation } from "@/lib/api";

interface CatchProbabilityGaugeProps {
  evaluation: TripEvaluation;
}

const colors = {
  GREEN: "var(--green)",
  AMBER: "var(--amber)",
  RED: "var(--red)",
  STOPPED: "var(--stopped)",
} as const;

export default function CatchProbabilityGauge({ evaluation }: CatchProbabilityGaugeProps) {
  const isStopped = evaluation.status === "STOPPED";
  const percentage = Math.max(0, Math.min(100, evaluation.reach_probability_pct));
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const color = colors[evaluation.status];

  return (
    <div
      className="relative grid size-[104px] shrink-0 place-items-center rounded-full"
      style={{ boxShadow: `0 6px 18px color-mix(in srgb, ${color} 24%, transparent)` }}
      role="img"
      aria-label={isStopped ? "Monitoring ended; no live catch estimate" : `${percentage}% estimated chance of making the connection`}
    >
      <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 104 104" aria-hidden="true">
        <circle cx="52" cy="52" r={radius} fill="none" stroke="var(--hairline)" strokeWidth="8" />
        {!isStopped ? (
          <circle
            cx="52"
            cy="52"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - percentage / 100)}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        ) : null}
      </svg>
      <span className="absolute inset-[10px] rounded-full opacity-[0.08]" style={{ backgroundColor: color }} aria-hidden="true" />
      <span className="relative z-10 text-center">
        <span className="block text-2xl font-bold leading-none tabular-nums tracking-[-0.05em] text-[var(--text-primary)]">
          {isStopped ? "—" : `${percentage}%`}
        </span>
        <span className="mt-2 block text-[10px] font-medium text-[var(--text-muted)]">{isStopped ? "ended" : "catch chance"}</span>
      </span>
    </div>
  );
}