"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import CatchProbabilityGauge from "@/components/CatchProbabilityGauge";
import HonestDataBadge from "@/components/HonestDataBadge";
import PlanBAlternatives from "@/components/PlanBAlternatives";
import ShareDelayDialog from "@/components/ShareDelayDialog";
import TransferTimeEstimate from "@/components/TransferTimeEstimate";
import TransferTimeline from "@/components/TransferTimeline";
import WeatherFogBadge from "@/components/WeatherFogBadge";
import WhatIfDelay from "@/components/WhatIfDelay";
import { isTripActive } from "@/lib/journey";
import type { MonitoredTransfer } from "@/lib/journey";

const verdicts = {
  GREEN: { title: "Safe to connect", label: "SAFE · GREEN", className: "status-green", textClassName: "text-[var(--green)]" },
  AMBER: { title: "Connection is tight", label: "AMBER · TIGHT", className: "status-amber", textClassName: "text-[var(--amber)]" },
  RED: { title: "Connection at risk", label: "RED · AT RISK", className: "status-red", textClassName: "text-[var(--red)]" },
  STOPPED: { title: "Monitoring ended", label: "STOPPED", className: "status-stopped", textClassName: "text-[var(--stopped)]" },
} as const;

interface CommuterStatusProps {
  transfer: MonitoredTransfer;
  index: number;
  isCheckingLive: boolean;
  isSyncingDelay: boolean;
  onCheckLive: (tripId: string) => void;
  onSyncDelay: (tripId: string, addedDelayMin: number) => Promise<void>;
}

export default function CommuterStatus({
  transfer,
  index,
  isCheckingLive,
  isSyncingDelay,
  onCheckLive,
  onSyncDelay,
}: CommuterStatusProps) {
  const [isShareOpen, setIsShareOpen] = useState(false);
  const { trip, evaluation } = transfer;
  const verdict = verdicts[evaluation.status];
  const atRisk = evaluation.status === "AMBER" || evaluation.status === "RED";
  const showTicketRules = atRisk || evaluation.effective_delay_min >= 180;

  return (
    <article className="surface-card min-w-0 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[var(--text-muted)]">
            Connection {index + 1} · {trip.junction}
          </p>
          <h2 className={`mt-1.5 break-words text-2xl font-bold tracking-[-0.035em] sm:text-[28px] ${verdict.textClassName}`}>
            {verdict.title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className={`rounded-full border px-3 py-2 text-[11px] font-bold tracking-[0.08em] sm:text-xs ${verdict.className}`}>
            {verdict.label}
          </span>
          <CatchProbabilityGauge evaluation={evaluation} />
        </div>
      </div>

      <p className="mt-4 break-words text-sm leading-6 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
        {evaluation.status === "STOPPED"
          ? "Monitoring has ended. Confirm current train and platform details with official sources."
          : evaluation.action}
      </p>

      <p className="mt-2 break-words text-xs leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
        {evaluation.status === "STOPPED"
          ? "Delay and buffer estimates are retained for context; no current catch probability is available."
          : `Current effective delay ${evaluation.effective_delay_min} min · remaining transfer buffer ${evaluation.margin_min} min.`}
      </p>
      <div className="mt-4 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3" aria-label="Connection timing summary">
        <div className="min-w-0 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)] px-3 py-3">
          <p className="text-xs font-medium leading-4 text-[var(--text-muted)]">Transfer needed</p>
          <p className="mt-1 break-words text-2xl font-bold leading-none tabular-nums tracking-[-0.04em] text-[var(--text-primary)] [overflow-wrap:anywhere]">
            {evaluation.transfer_time_min}<span className="ml-1 text-xs font-semibold tracking-normal text-[var(--text-muted)]">min</span>
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)] px-3 py-3">
          <p className="text-xs font-medium leading-4 text-[var(--text-muted)]">Scheduled gap</p>
          <p className="mt-1 break-words text-2xl font-bold leading-none tabular-nums tracking-[-0.04em] text-[var(--text-primary)] [overflow-wrap:anywhere]">
            {evaluation.chart_breakdown.layover_mins}<span className="ml-1 text-xs font-semibold tracking-normal text-[var(--text-muted)]">min</span>
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)] px-3 py-3">
          <p className="text-xs font-medium leading-4 text-[var(--text-muted)]">Remaining margin</p>
          <p className={`mt-1 break-words text-2xl font-bold leading-none tabular-nums tracking-[-0.04em] [overflow-wrap:anywhere] ${verdict.textClassName}`}>
            {evaluation.margin_min}<span className="ml-1 text-xs font-semibold tracking-normal text-[var(--text-muted)]">min</span>
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)] px-3 py-3">
          <p className="text-xs font-medium leading-4 text-[var(--text-muted)]">Effective delay</p>
          <p className="mt-1 break-words text-2xl font-bold leading-none tabular-nums tracking-[-0.04em] text-[var(--text-primary)] [overflow-wrap:anywhere]">
            {evaluation.effective_delay_min}<span className="ml-1 text-xs font-semibold tracking-normal text-[var(--text-muted)]">min</span>
          </p>
        </div>
      </div>
      <p className="mt-3 break-words text-xs leading-5 text-[var(--text-muted)] [overflow-wrap:anywhere]">
        Profile {evaluation.corridor_used} · recovery credit {evaluation.recovery_credit_min} min · {evaluation.historical_confidence} match confidence · curated estimate
      </p>
      {transfer.weather && transfer.weather.fog_level !== "UNKNOWN" ? (
        <div className="mt-3"><WeatherFogBadge weather={transfer.weather} /></div>
      ) : null}
      <div className="mt-3 rounded-lg border border-[var(--hairline)] bg-[var(--subtle)] px-3 py-2">
        <TransferTimeEstimate evaluation={evaluation} junction={trip.junction} />
      </div>

      <div className="mt-5 space-y-3">
        <TransferTimeline transfer={transfer} />
        <PlanBAlternatives transfer={transfer} />
      </div>

      {atRisk ? (
        <div className="mt-4 rounded-xl border border-[var(--amber-border)] bg-[var(--amber-surface)] px-4 py-3.5">
          <p className="text-xs font-semibold text-[var(--amber)]">
            Backup train: {trip.leg2_train}
          </p>
          {showTicketRules && evaluation.ticket_rules.length > 0 ? (
            <div className="mt-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--amber)]">
                Ticket guidance
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[var(--text-primary)] [overflow-wrap:anywhere]">
                {evaluation.ticket_rules.map((rule) => <li key={rule} className="break-words">{rule}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      ) : showTicketRules && evaluation.ticket_rules.length > 0 ? (
        <div className="mt-4 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)] px-4 py-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">Ticket guidance</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[var(--text-secondary)] [overflow-wrap:anywhere]">
            {evaluation.ticket_rules.map((rule) => <li key={rule} className="break-words">{rule}</li>)}
          </ul>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {isTripActive(trip) ? (
          <button type="button" onClick={() => onCheckLive(trip.trip_id)} disabled={isCheckingLive} className="secondary-button min-h-11">
            {isCheckingLive ? "Checking live status…" : "Check live status"}
          </button>
        ) : null}
        <button type="button" onClick={() => setIsShareOpen(true)} className="secondary-button share-button min-h-11">
          <Share2 size={15} aria-hidden="true" /> Share delay check
        </button>
      </div>
      {transfer.liveError ? <p role="alert" className="error-banner mt-3">{transfer.liveError}</p> : null}

      <details className="group mt-4 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)]">
        <summary className="min-h-12 cursor-pointer px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
          Details · data confidence and what-if
        </summary>
        <div className="space-y-3 border-t border-[var(--hairline)] p-3 sm:p-4">
          <HonestDataBadge evaluation={evaluation} />
          <WhatIfDelay transfer={transfer} isSyncing={isSyncingDelay} onSync={onSyncDelay} />
        </div>
      </details>
      <ShareDelayDialog transfer={transfer} open={isShareOpen} onClose={() => setIsShareOpen(false)} />
    </article>
  );
}