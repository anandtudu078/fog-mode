import type { ChartBreakdown, TripEvaluation } from "@/lib/api";
import { formatDuration } from "@/lib/formatDuration";

interface BufferChartProps {
  breakdown: ChartBreakdown;
  status: TripEvaluation["status"];
}

const statusBarColors: Record<TripEvaluation["status"], string> = {
  GREEN: "bg-[var(--green)]",
  AMBER: "bg-[var(--amber)]",
  RED: "bg-[var(--red)]",
  STOPPED: "bg-[var(--stopped)]",
};

export default function BufferChart({ breakdown, status }: BufferChartProps) {
  const requiredBuffer =
    breakdown.predicted_arrival_delay +
    breakdown.predicted_cross_mins +
    breakdown.occasion_crowd_mins +
    breakdown.stale_buffer_mins;
  const scale = Math.max(breakdown.layover_mins, requiredBuffer, 1);
  const remainingLabel = `${breakdown.remaining_buffer > 0 ? "+" : ""}${formatDuration(breakdown.remaining_buffer)}`;

  return (
    <figure className="rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[11px] font-semibold text-[var(--text-primary)]">Buffer vs transfer window</span>
        <span className="text-[10px] text-[var(--text-muted)]">Estimated from priors &amp; buffer</span>
      </figcaption>
      <div
        className="mt-3 space-y-2.5"
        role="img"
        aria-label={`Transfer window ${formatDuration(breakdown.layover_mins)}; estimated time needed ${formatDuration(requiredBuffer)}; remaining buffer ${remainingLabel}.`}
      >
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.25rem] items-center gap-2 text-[10px]">
          <span className="text-[var(--text-secondary)]">Transfer</span>
          <span className="h-2 overflow-hidden rounded-full bg-[var(--subtle)]">
            <span
              className="block h-full rounded-full bg-[var(--text-muted)]"
              style={{ width: `${(breakdown.layover_mins / scale) * 100}%` }}
            />
          </span>
          <span className="text-right tabular-nums text-[var(--text-secondary)]">{formatDuration(breakdown.layover_mins)}</span>
        </div>
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.25rem] items-center gap-2 text-[10px]">
          <span className="text-[var(--text-secondary)]">Used buffer</span>
          <span className="h-2 overflow-hidden rounded-full bg-[var(--subtle)]">
            <span
              className={`block h-full rounded-full ${statusBarColors[status]}`}
              style={{ width: `${(requiredBuffer / scale) * 100}%` }}
            />
          </span>
          <span className="text-right tabular-nums text-[var(--text-secondary)]">{formatDuration(requiredBuffer)}</span>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--hairline)] pt-2.5">
        <p className="text-[10px] leading-4 text-[var(--text-muted)]">
          Delay {formatDuration(breakdown.predicted_arrival_delay)} + crossing {formatDuration(breakdown.predicted_cross_mins)} + crowd {formatDuration(breakdown.occasion_crowd_mins)} + stale {formatDuration(breakdown.stale_buffer_mins)}
        </p>
        <p className="text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">Remaining {remainingLabel}</p>
      </div>
    </figure>
  );
}