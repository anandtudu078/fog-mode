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
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const color = colors[evaluation.status];

  return (
    <div
      className="relative grid size-[88px] shrink-0 place-items-center"
      role="img"
      aria-label={isStopped ? "Monitoring ended; no live catch estimate" : `${percentage}% estimated chance of making the connection`}
    >
      <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 88 88" aria-hidden="true">
        <circle cx="44" cy="44" r={radius} fill="none" stroke="var(--hairline)" strokeWidth="7" />
        {!isStopped ? (
          <circle
            cx="44"
            cy="44"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - percentage / 100)}
            className="transition-[stroke-dashoffset] duration-300"
          />
        ) : null}
      </svg>
      <span className="text-center">
        <span className="block text-[22px] font-semibold leading-none tabular-nums tracking-[-0.05em] text-[var(--text-primary)]">
          {isStopped ? "—" : `${percentage}%`}
        </span>
        <span className="mt-1 block text-[9px] font-medium text-[var(--text-muted)]">{isStopped ? "ended" : "catch chance"}</span>
      </span>
    </div>
  );
}