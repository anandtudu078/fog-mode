"use client";

import { Clock3, LoaderCircle, Radio, TrainFront } from "lucide-react";
import BufferChart from "@/components/BufferChart";
import type { MonitoredTransfer } from "@/lib/journey";
import { isTripActive } from "@/lib/journey";

interface TransferPassProps {
  transfer: MonitoredTransfer;
  index: number;
  isCheckingLive: boolean;
  onCheckLive: (tripId: string) => void;
}

const verdicts = {
  GREEN: { title: "Safe to connect", className: "status-green" },
  AMBER: { title: "Connection is tight", className: "status-amber" },
  RED: { title: "Connection at risk", className: "status-red" },
  STOPPED: { title: "Monitoring ended", className: "status-stopped" },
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
      <div className="border-b border-[#eef0f4] px-5 pb-5 pt-5 sm:px-7 sm:pb-6 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[#8992a0]">Connection {index + 1}</p>
            <h2 className="mt-1.5 break-words text-xl font-semibold tracking-[-0.035em] text-[#111b2d] sm:text-[22px]">
              {verdict.title}
            </h2>
          </div>
          <span className={`shrink-0 rounded-full border px-3 py-1.5 text-[10px] font-bold tracking-[0.1em] ${verdict.className}`}>
            {evaluation.status}
          </span>
        </div>

        <div className="route-spine mt-6 grid grid-cols-3 gap-2">
          <div className="relative z-[1] min-w-0 text-left">
            <span className="inline-flex size-4 items-center justify-center rounded-full border-2 border-[#647187] bg-white" aria-hidden="true">
              <span className="size-1 rounded-full bg-[#647187]" />
            </span>
            <p className="mt-2 truncate text-[10px] font-medium text-[#8992a0]">Arriving train</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-[#273449] [overflow-wrap:anywhere]">{trip.leg1_train}</p>
            <p className="mt-0.5 text-[11px] tabular-nums text-[#7d8798]">{arrivalTime ? `Arrives ${arrivalTime}` : "Train 1"}</p>
          </div>
          <div className="relative z-[1] min-w-0 text-center">
            <span className="mx-auto inline-flex size-4 items-center justify-center rounded-full border-2 border-[#0b1220] bg-white" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-[#0b1220]" />
            </span>
            <p className="mt-2 truncate text-[10px] font-medium text-[#8992a0]">Change at</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-[#273449] [overflow-wrap:anywhere]" title={trip.junction}>{trip.junction}</p>
            <p className="mt-0.5 text-[11px] text-[#7d8798]">{trip.nsg_tier}</p>
          </div>
          <div className="relative z-[1] min-w-0 text-right">
            <span className="ml-auto inline-flex size-4 items-center justify-center rounded-full border-2 border-[#647187] bg-white" aria-hidden="true">
              <span className="size-1 rounded-full bg-[#647187]" />
            </span>
            <p className="mt-2 truncate text-[10px] font-medium text-[#8992a0]">Next train</p>
            <p className="mt-0.5 break-words text-sm font-semibold text-[#273449] [overflow-wrap:anywhere]">{trip.leg2_train}</p>
            <p className="mt-0.5 text-[11px] tabular-nums text-[#7d8798]">{departureTime ? `Departs ${departureTime}` : "Train 2"}</p>
          </div>
        </div>
      </div>

      <div className="px-4 py-4 sm:px-7 sm:py-5">
        <div className="grid grid-cols-3 divide-x divide-[#e7eaf0] rounded-2xl bg-[#f7f8fa] py-3.5">
          <div className="px-2 text-center sm:px-4">
            <p className="text-[10px] font-medium text-[#788396]">Margin</p>
            <p className="mt-1 break-words text-[21px] font-semibold leading-none tabular-nums tracking-[-0.04em] text-[#172236] [overflow-wrap:anywhere] sm:text-[25px]">
              {evaluation.margin_min}<span className="ml-1 text-[10px] font-medium tracking-normal text-[#7d8798]">min</span>
            </p>
          </div>
          <div className="px-2 text-center sm:px-4">
            <p className="text-[10px] font-medium text-[#788396]">Effective delay</p>
            <p className="mt-1 break-words text-[21px] font-semibold leading-none tabular-nums tracking-[-0.04em] text-[#172236] [overflow-wrap:anywhere] sm:text-[25px]">
              {evaluation.effective_delay_min}<span className="ml-1 text-[10px] font-medium tracking-normal text-[#7d8798]">min</span>
            </p>
          </div>
          <div className="px-2 text-center sm:px-4">
            <p className="text-[10px] font-medium text-[#788396]">Station walk</p>
            <p className="mt-1 break-words text-[21px] font-semibold leading-none tabular-nums tracking-[-0.04em] text-[#172236] [overflow-wrap:anywhere] sm:text-[25px]">
              {evaluation.walk_time_min}<span className="ml-1 text-[10px] font-medium tracking-normal text-[#7d8798]">min</span>
            </p>
          </div>
        </div>

        <div className="mt-4">
          <BufferChart breakdown={evaluation.chart_breakdown} status={evaluation.status} />
        </div>

        <div className="mt-4 rounded-xl border border-[#edf0f4] bg-white px-3.5 py-3">
          <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-[#8a94a3]">Historical winter-fog comparison</p>
          <p className="mt-1 break-words text-[11px] leading-5 text-[#657084] [overflow-wrap:anywhere]">
            {evaluation.comparison_summary}
          </p>
          <div className="mt-3 grid gap-2 text-[11px] text-[#657084] sm:grid-cols-2">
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
          <p className="mt-2 text-[10px] leading-5 text-[#8992a0]">
            Curated planning prior · {evaluation.historical_comparison.sample_count} prior weight · no live NTES/IRCTC scraping.
          </p>
        </div>

        <div className="mt-4 grid gap-2.5 rounded-xl border border-[#edf0f4] px-3.5 py-3 sm:grid-cols-2">
          <div className="flex min-w-0 items-start gap-2 text-[11px] leading-5 text-[#657084]">
            <Clock3 size={14} className="mt-0.5 shrink-0 text-[#8792a2]" aria-hidden="true" />
            <span>
              {evaluation.stale_buffer_min > 0
                ? `Quiet feed · ${evaluation.stale_buffer_min} min buffer included.`
                : "No extra quiet-feed buffer applied."}
            </span>
          </div>
          <div className="flex min-w-0 items-start gap-2 text-[11px] leading-5 text-[#657084] sm:justify-end">
            <Radio size={14} className="mt-0.5 shrink-0 text-[#8792a2]" aria-hidden="true" />
            <span className="break-words [overflow-wrap:anywhere]">{transfer.alertMessage}</span>
          </div>
          <div className="sm:col-span-2">
            <p className="text-[9px] font-semibold uppercase tracking-[0.15em] text-[#8a94a3]">History &amp; Crowd</p>
            <p className="mt-1 break-words text-[11px] leading-5 text-[#657084] [overflow-wrap:anywhere]">
              Delay: {historyCount > 0 ? `${historyCount} sample${historyCount === 1 ? "" : "s"}` : "No history yet"}
              {" · "}Crowd: {crowdCount > 0 ? (evaluation.crowd_forecast ?? "No forecast") : "No history yet"}
              {" · "}{crowdCount} crowd sample{crowdCount === 1 ? "" : "s"}
              {" · "}{evaluation.confidence ?? "Low"} confidence
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 break-words text-sm leading-6 text-[#455166] [overflow-wrap:anywhere]">{evaluation.action}</p>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {transfer.dataSource ? (
              <span className="rounded-full border border-[#e6e9ef] bg-[#f7f8fa] px-2.5 py-1 text-[10px] font-medium text-[#657084]">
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
              <span className="text-[11px] font-medium text-[#7d8798]">Monitoring stopped</span>
            )}
          </div>
        </div>
        {transfer.liveError ? <p role="alert" className="error-banner mt-3">{transfer.liveError}</p> : null}

        {showTicketRules && evaluation.ticket_rules.length > 0 ? (
          <aside className="mt-5" aria-label="Action and ticket guidance">
            <div className="ticket-divider mb-4" />
            <div className="rounded-xl bg-[#f7f8fa] px-4 py-3.5">
              <h3 className="text-xs font-semibold text-[#263246]">What you can do</h3>
              <p className="mt-1 break-words text-xs leading-5 text-[#566176] [overflow-wrap:anywhere]">{evaluation.action}</p>
              <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#788396]">Ticket &amp; TDR rules</h4>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[#657084] [overflow-wrap:anywhere]">
                {evaluation.ticket_rules.map((rule) => <li key={rule} className="break-words">{rule}</li>)}
              </ul>
            </div>
          </aside>
        ) : null}
      </div>
    </article>
  );
}