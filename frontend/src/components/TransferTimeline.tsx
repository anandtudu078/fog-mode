import { ArrowRight, Footprints, TrainFront } from "lucide-react";
import type { MonitoredTransfer } from "@/lib/journey";
import { formatDuration } from "@/lib/formatDuration";

function clockTime(minutes?: number): string | undefined {
  if (minutes === undefined || !Number.isFinite(minutes)) return undefined;
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

interface TransferTimelineProps {
  transfer: MonitoredTransfer;
}

export default function TransferTimeline({ transfer }: TransferTimelineProps) {
  const { trip, evaluation } = transfer;
  const arrival = clockTime(trip.leg1_arr_min);
  const departure = clockTime(trip.leg2_dep_min);

  return (
    <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5" aria-labelledby={`timeline-${trip.trip_id}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`timeline-${trip.trip_id}`} className="text-sm font-semibold text-[var(--text-primary)]">Transfer timeline</h3>
        <span className="text-[10px] font-medium text-[var(--text-muted)]">Schematic · platforms not live-verified</span>
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-2">
        <div className="min-w-0">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-[var(--subtle)] text-[var(--text-secondary)]"><TrainFront size={16} aria-hidden="true" /></span>
          <p className="mt-2 text-[10px] font-semibold text-[var(--text-primary)]">Arrival platform</p>
          <p className="mt-1 text-[10px] leading-4 text-[var(--text-muted)]">Platform to be confirmed at station</p>
          {arrival ? <p className="mt-1 text-[10px] tabular-nums text-[var(--text-secondary)]">Arrives {arrival}</p> : null}
        </div>
        <ArrowRight className="mt-2 text-[var(--text-muted)]" size={14} aria-hidden="true" />
        <div className="min-w-0">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-[var(--green-surface)] text-[var(--green)]"><Footprints size={16} aria-hidden="true" /></span>
          <p className="mt-2 text-[10px] font-semibold text-[var(--text-primary)]">Walk / FOB</p>
          <p className="mt-1 text-[10px] leading-4 text-[var(--text-muted)]">Follow signs; ask staff or porter if needed</p>
          <p className="mt-1 text-[10px] tabular-nums text-[var(--text-secondary)]">Estimate · {formatDuration(evaluation.walk_time_min)}</p>
        </div>
        <ArrowRight className="mt-2 text-[var(--text-muted)]" size={14} aria-hidden="true" />
        <div className="min-w-0 text-right">
          <span className="ml-auto inline-flex size-8 items-center justify-center rounded-full bg-[var(--subtle)] text-[var(--text-secondary)]"><TrainFront size={16} aria-hidden="true" /></span>
          <p className="mt-2 text-[10px] font-semibold text-[var(--text-primary)]">Departure platform</p>
          <p className="mt-1 text-[10px] leading-4 text-[var(--text-muted)]">Platform to be confirmed at station</p>
          {departure ? <p className="mt-1 text-[10px] tabular-nums text-[var(--text-secondary)]">Departs {departure}</p> : null}
        </div>
      </div>
      <p className="mt-3 border-t border-dashed border-[var(--hairline)] pt-3 text-[10px] leading-4 text-[var(--text-muted)]">
        Illustrative route only; actual platforms, exits, lifts, FOBs, and walking routes vary by station and must be checked locally.
      </p>
    </section>
  );
}