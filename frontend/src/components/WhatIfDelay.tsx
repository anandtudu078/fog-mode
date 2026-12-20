"use client";

import { useState } from "react";
import { ChevronDown, LoaderCircle, Sparkles } from "lucide-react";
import type { TripEvaluation } from "@/lib/api";
import type { MonitoredTransfer } from "@/lib/journey";
import { formatDuration } from "@/lib/formatDuration";

interface WhatIfDelayProps {
  transfer: MonitoredTransfer;
  isSyncing: boolean;
  onSync: (tripId: string, addedDelayMin: number) => Promise<void>;
}

function previewProbability(remainingBuffer: number): number {
  if (remainingBuffer < 0) return Math.max(0, Math.min(34, Math.trunc(35 + remainingBuffer)));
  if (remainingBuffer < 25) return Math.min(74, 35 + roundHalfToEven(39 * remainingBuffer / 24));
  return Math.min(100, 75 + roundHalfToEven(25 * Math.min(1, (remainingBuffer - 25) / 100)));
}

function roundHalfToEven(value: number): number {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (fraction === 0.5) return lower % 2 === 0 ? lower : lower + 1;
  return Math.round(value);
}

function previewStatus(buffer: number): TripEvaluation["status"] {
  if (buffer >= 25) return "GREEN";
  if (buffer >= 0) return "AMBER";
  return "RED";
}

const statusColor = {
  GREEN: "text-[var(--green)]",
  AMBER: "text-[var(--amber)]",
  RED: "text-[var(--red)]",
  STOPPED: "text-[var(--stopped)]",
} as const;

export default function WhatIfDelay({ transfer, isSyncing, onSync }: WhatIfDelayProps) {
  const [addedDelayMin, setAddedDelayMin] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const stopped = transfer.evaluation.status === "STOPPED";
  const evaluation = transfer.evaluation;
  const otherDelayEstimates = [
    evaluation.historical_expected_delay_mins,
    evaluation.hist_avg_delay_min ?? 0,
    evaluation.external_avg_delay_min ?? 0,
  ];
  const currentEstimatedDelay = Math.max(transfer.trip.leg1_delay_min, ...otherDelayEstimates);
  const previewEstimatedDelay = Math.max(transfer.trip.leg1_delay_min + addedDelayMin, ...otherDelayEstimates);
  const previewMargin = evaluation.margin_min - (previewEstimatedDelay - currentEstimatedDelay);
  const probability = previewProbability(previewMargin);
  const status = previewStatus(previewMargin);

  async function sync() {
    setError("");
    setMessage("");
    try {
      await onSync(transfer.trip.trip_id, addedDelayMin);
      setMessage("Simulation synced to the backend. Any alert follows the existing status-transition rules.");
    } catch (syncError) {
      setError(syncError instanceof Error ? syncError.message : "Could not sync this simulation.");
    }
  }

  return (
    <details className="group rounded-xl border border-[var(--hairline)] bg-[var(--surface)]">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2"><Sparkles size={15} aria-hidden="true" /> What-if delay preview</span>
        <ChevronDown size={15} className="transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-t border-[var(--hairline)] px-4 py-4">
        <label className="block text-[11px] font-medium text-[var(--text-secondary)]" htmlFor={`what-if-${transfer.trip.trip_id}`}>
          Add delay · <span className="tabular-nums">+{formatDuration(addedDelayMin)}</span>
          <input
            id={`what-if-${transfer.trip.trip_id}`}
            type="range"
            min="0"
            max="180"
            step="5"
            value={addedDelayMin}
            disabled={stopped || isSyncing}
            onChange={(event) => setAddedDelayMin(Number(event.target.value))}
            className="range-input mt-2 w-full accent-[var(--primary)]"
          />
          <span className="mt-1 flex justify-between text-[10px] tabular-nums text-[var(--text-muted)]"><span>+{formatDuration(0)}</span><span>+{formatDuration(180)}</span></span>
        </label>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--subtle)] px-3 py-2.5">
          <p className="text-[11px] leading-5 text-[var(--text-secondary)]">
            Preview only · margin <span className="font-semibold tabular-nums">{formatDuration(previewMargin)}</span>
          </p>
          <p className={`text-xs font-semibold tabular-nums ${statusColor[stopped ? "STOPPED" : status]}`}>
            {stopped ? "Monitoring ended" : `${probability}% · ${status}`}
          </p>
        </div>
        <p className="mt-2 text-[10px] leading-4 text-[var(--text-muted)]">This slider updates locally and sends no request or alert. Sync only if you want to apply the simulation to the monitored trip.</p>
        <button type="button" onClick={() => void sync()} disabled={stopped || isSyncing} className="secondary-button mt-3 min-h-11 w-full sm:w-auto">
          {isSyncing ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
          {isSyncing ? "Syncing simulation…" : "Sync simulation to backend"}
        </button>
        {message ? <p role="status" className="mt-2 text-[11px] leading-5 text-[var(--green)]">{message}</p> : null}
        {error ? <p role="alert" className="error-banner mt-2">{error}</p> : null}
      </div>
    </details>
  );
}