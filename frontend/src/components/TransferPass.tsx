"use client";

import { Clock3, LoaderCircle, Radio, TrainFront } from "lucide-react";
import BufferChart from "@/components/BufferChart";
import TransferTimeEstimate from "@/components/TransferTimeEstimate";
import type { MonitoredTransfer } from "@/lib/journey";
import { isTripActive } from "@/lib/journey";

interface TransferPassProps {
  transfer: MonitoredTransfer;
  index: number;
  isCheckingLive: boolean;
  onCheckLive: (tripId: string) => void;
}

const verdicts = {
  GREEN: { title: "Safe to connect", label: "SAFE · GREEN", className: "status-green", textClassName: "text-[var(--green)]" },
  AMBER: { title: "Connection is tight", label: "AMBER · TIGHT", className: "status-amber", textClassName: "text-[var(--amber)]" },
  RED: { title: "Connection at risk", label: "RED · AT RISK", className: "status-red", textClassName: "text-[var(--red)]" },
  STOPPED: { title: "Monitoring ended", label: "STOPPED", className: "status-stopped", textClassName: "text-[var(--stopped)]" },
} as const;

function clockTime(minutes?: number): string | undefined {
  if (minutes === undefined || !Number.isFinite(minutes)) return undefined;
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

export default function TransferPass({ transfer, index, isCheckingLive, onCheckLive }: TransferPassProps) {
  const { trip, evaluation } = transfer;
  const verdict = verdicts[evaluation.status];
  const showTicketRules =
    evaluation.status === "AMBER" || evaluation.status === "RED" || evaluation.effective_delay_min >= 180;
  const historyCount = evaluation.hist_samples ?? 0;
  const crowdCount = evaluation.crowd_samples ?? 0;
  const arrivalTime = clockTime(trip.leg1_arr_min);
  const departureTime = clockTime(trip.leg2_dep_min);

  return (
    <article className="surface-card min-w-0 overflow-hidden">
      <div className="border-b border-[var(--hairline)] px-5 pb-5 pt-5 sm:px-7 sm:pb-6 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[var(--text-muted)]">Connection {index + 1}</p>
            <h2 className={`mt-1.5 break-words text-2xl font-bold tracking-[-0.035em] sm:text-[28px] ${verdict.textClassName}`}>
              {verdict.title}
            </h2>
          </div>
          <span className={`shrink-0 rounded-full border px-3 py-2 text-[11px] font-bold tracking-[0.08em] sm:text-xs ${verdict.className}`}>
            {verdict.label}
          </span>
        </div>

        <div className="route-spine mt-6 grid grid-cols-3 gap-2">
          <div className="relative z-[1] min-w-0 text-left">
            <span className="inline-flex size-4 items-center justify-center rounded-full border-2 border-[var(--text-muted)] bg-[var(--surface)]" aria-hidden="true">
              <span className="size-1 rounded-full bg-[var(--text-muted)]" />
            </span>
            <p className="mt-2 truncate text-[10px] font-medium text-[var(--text-muted)]">Arriving train</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{trip.leg1_train}</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-secondary)]">{arrivalTime ? `Arrives ${arrivalTime}` : "Train 1"}</p>
          </div>
          <div className="relative z-[1] min-w-0 text-center">
            <span className="mx-auto inline-flex size-4 items-center justify-center rounded-full border-2 border-[var(--primary)] bg-[var(--surface)]" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-[var(--primary)]" />
            </span>
            <p className="mt-2 truncate text-[10px] font-medium text-[var(--text-muted)]">Change at</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]" title={trip.junction}>{trip.junction}</p>
            <p className="mt-0.5 text-xs font-medium text-[var(--text-muted)]">{trip.nsg_tier}</p>
          </div>
          <div className="relative z-[1] min-w-0 text-right">
            <span className="ml-auto inline-flex size-4 items-center justify-center rounded-full border-2 border-[var(--text-muted)] bg-[var(--surface)]" aria-hidden="true">
              <span className="size-1 rounded-full bg-[var(--text-muted)]" />
            </span>
            <p className="mt-2 truncate text-[10px] font-medium text-[var(--text-muted)]">Next train</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-[var(--text-primary)] [overflow-wrap:anywhere]">{trip.leg2_train}</p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-secondary)]">{departureTime ? `Departs ${departureTime}` : "Train 2"}</p>
          </div>
        </div>
        <div className="mt-4 rounded-lg border border-[var(--hairline)] bg-[var(--subtle)] px-3 py-2">
          <TransferTimeEstimate evaluation={evaluation} junction={trip.junction} />
        </div>
      </div>

      <div className="px-4 py-4 sm:px-7 sm:py-5">
        <div className="grid grid-cols-3 divide-x divide-[var(--hairline)] rounded-2xl bg-[var(--subtle)] py-3.5">
          <div className="px-2 text-center sm:px-4">
            <p className="text-xs font-medium text-[var(--text-muted)]">Margin</p>
            <p className={`mt-1 break-words text-[22px] font-bold leading-none tabular-nums tracking-[-0.04em] [overflow-wrap:anywhere] sm:text-[26px] ${verdict.textClassName}`}>
              {evaluation.margin_min}<span className="ml-1 text-[10px] font-medium tracking-normal text-[var(--text-muted)]">min</span>
            </p>
          </div>
          <div className="px-2 text-center sm:px-4">
            <p className="text-xs font-medium text-[var(--text-muted)]">Effective delay</p>
            <p className="mt-1 break-words text-[22px] font-bold leading-none tabular-nums tracking-[-0.04em] text-[var(--text-primary)] [overflow-wrap:anywhere] sm:text-[26px]">
              {evaluation.effective_delay_min}<span className="ml-1 text-[10px] font-medium tracking-normal text-[var(--text-muted)]">min</span>
            </p>
          </div>
          <div className="px-2 text-center sm:px-4">
            <p className="text-xs font-medium text-[var(--text-muted)]">Station walk</p>
            <p className="mt-1 break-words text-[22px] font-bold leading-none tabular-nums tracking-[-0.04em] text-[var(--text-primary)] [overflow-wrap:anywhere] sm:text-[26px]">
              {evaluation.walk_time_min}<span className="ml-1 text-[10px] font-medium tracking-normal text-[var(--text-muted)]">min</span>
            </p>
          </div>
        </div>

        <div className="mt-4">
          <BufferChart breakdown={evaluation.chart_breakdown} status={evaluation.status} />
        </div>

        <div className="mt-4 rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-3">
          <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-[var(--text-muted)]">Historical winter-fog comparison</p>
          <p className="mt-1 break-words text-[11px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
            {evaluation.comparison_summary}
          </p>
          <div className="mt-3 grid gap-2 text-[11px] text-[var(--text-secondary)] sm:grid-cols-2">
            <p className="tabular-nums">
              Arrival delta · p50 {evaluation.historical_comparison.p50_arrival_delta_min} min · p85 {evaluation.historical_comparison.p85_arrival_delta_min} min · p90 {evaluation.historical_comparison.p90_arrival_delta_min} min
            </p>
            <p className="tabular-nums">
              On-time chance estimate · {evaluation.on_time_probability}%
            </p>
            <p className="tabular-nums">
              Platform crossing · p50 {evaluation.platform_history.p50_crossing_min} min · p85 {evaluation.platform_history.p85_crossing_min} min
            </p>
            <p className="tabular-nums">
              Buffer · {evaluation.effective_buffer} min total ({evaluation.effective_buffer_breakdown.arrival_delay_min} delay + {evaluation.effective_buffer_breakdown.stale_uncertainty_min} stale + {evaluation.effective_buffer_breakdown.platform_crossing_min} crossing)
            </p>
          </div>
          <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">
            Curated planning prior · {evaluation.historical_comparison.sample_count} prior weight · no live NTES/IRCTC scraping.
          </p>
        </div>

        <div className="mt-4 grid gap-2.5 rounded-xl border border-[var(--hairline)] px-3.5 py-3 sm:grid-cols-2">
          <div className="flex min-w-0 items-start gap-2 text-[11px] leading-5 text-[var(--text-secondary)]">
            <Clock3 size={14} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span>
              {evaluation.stale_buffer_min > 0
                ? `Quiet feed · ${evaluation.stale_buffer_min} min buffer included.`
                : "No extra quiet-feed buffer applied."}
            </span>
          </div>
          <div className="flex min-w-0 items-start gap-2 text-[11px] leading-5 text-[var(--text-secondary)] sm:justify-end">
            <Radio size={14} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span className="break-words [overflow-wrap:anywhere]">{transfer.alertMessage}</span>
          </div>
          <div className="sm:col-span-2">
            <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-[var(--text-muted)]">History &amp; Crowd</p>
            <p className="mt-1 break-words text-[11px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
              Delay: {historyCount > 0 ? `${historyCount} sample${historyCount === 1 ? "" : "s"}` : "No history yet"}
              {" · "}Crowd: {crowdCount > 0 ? (evaluation.crowd_forecast ?? "No forecast") : "No history yet"}
              {" · "}{crowdCount} crowd sample{crowdCount === 1 ? "" : "s"}
              {" · "}{evaluation.confidence ?? "Low"} confidence
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 break-words text-sm leading-6 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{evaluation.action}</p>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {transfer.dataSource ? (
              <span className="rounded-full border border-[var(--hairline)] bg-[var(--subtle)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)]">
                {transfer.dataSource === "railradar_live" ? "RailRadar live" : "Stored fallback"}
              </span>
            ) : null}
            {isTripActive(trip) ? (
              <button
                type="button"
                onClick={() => onCheckLive(trip.trip_id)}
                disabled={isCheckingLive}
                className="secondary-button min-h-11 px-3 py-2 text-[11px]"
              >
                {isCheckingLive ? <LoaderCircle className="animate-spin" size={14} aria-hidden="true" /> : <TrainFront size={14} aria-hidden="true" />}
                Check live status
              </button>
            ) : (
              <span className="text-[11px] font-medium text-[var(--text-muted)]">Monitoring stopped</span>
            )}
          </div>
        </div>
        {transfer.liveError ? <p role="alert" className="error-banner mt-3">{transfer.liveError}</p> : null}

        {showTicketRules && evaluation.ticket_rules.length > 0 ? (
          <aside className="mt-5" aria-label="Action and ticket guidance">
            <div className="ticket-divider mb-4" />
            <div className="rounded-xl bg-[var(--subtle)] px-4 py-3.5">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">What you can do</h3>
              <p className="mt-1 break-words text-xs leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">{evaluation.action}</p>
              <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Ticket &amp; TDR rules</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
                {evaluation.ticket_rules.map((rule) => <li key={rule} className="break-words">{rule}</li>)}
              </ul>
            </div>
          </aside>
        ) : null}
      </div>
    </article>
  );
}