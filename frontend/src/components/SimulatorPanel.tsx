"use client";

import { ChevronDown, CloudFog, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { SimulateDelayResponse } from "@/lib/api";
import type { MonitoredTransfer } from "@/lib/journey";
import { formatDuration } from "@/lib/formatDuration";

interface SimulatorPanelProps {
  transfers: MonitoredTransfer[];
  isApplying: boolean;
  onApply: (tripId: string, delayMin: number, pingAgeMin: number) => Promise<SimulateDelayResponse>;
}

export default function SimulatorPanel({ transfers, isApplying, onApply }: SimulatorPanelProps) {
  const activeTransfers = transfers.filter(({ trip }) => trip.active !== false && trip.status !== "STOPPED");
  const [tripId, setTripId] = useState(activeTransfers[0]?.trip.trip_id ?? "");
  const [delayMin, setDelayMin] = useState(45);
  const [pingAgeMin, setPingAgeMin] = useState(5);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const activeTripId = activeTransfers.some(({ trip }) => trip.trip_id === tripId)
    ? tripId
    : activeTransfers[0]?.trip.trip_id ?? "";

  async function applyDelay() {
    if (!activeTripId) return;
    setResult("");
    setError("");
    try {
      const response = await onApply(activeTripId, delayMin, pingAgeMin);
      const transition = response.old_status === response.new_status
        ? `Status stays ${response.new_status}`
        : `Status changes ${response.old_status} → ${response.new_status}`;
      const alert = response.sns_alert_sent
        ? "Email alert sent."
        : "Alerts send only when status changes to AMBER or RED.";
      setResult(`${transition}. ${alert}`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not apply the simulated delay.");
    }
  }

  return (
    <details className="drawer-card group">
      <summary className="drawer-summary">
        <span className="inline-flex items-center gap-2.5"><CloudFog size={16} aria-hidden="true" /> Simulate fog delay</span>
        <ChevronDown size={16} className="transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="grid gap-5 border-t border-[var(--hairline)] px-4 py-4 sm:grid-cols-2 sm:p-5">
        {activeTransfers.length > 1 ? (
          <label className="sm:col-span-2">
            <span className="field-label">Connection to test</span>
            <select value={activeTripId} onChange={(event) => setTripId(event.target.value)} className="field-input">
              {activeTransfers.map(({ trip }, index) => (
                <option key={trip.trip_id} value={trip.trip_id}>Connection {index + 1} · {trip.junction}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          <span className="field-label">Train delay · <span className="tabular-nums">{formatDuration(delayMin)}</span></span>
          <input
            type="range"
            min="0"
            max="300"
            step="5"
            value={delayMin}
            onChange={(event) => setDelayMin(Number(event.target.value))}
            className="range-input mt-2 w-full accent-[var(--primary)]"
          />
          <span className="mt-1 flex justify-between text-[10px] tabular-nums text-[var(--text-muted)]"><span>0 min</span><span>300 min</span></span>
        </label>
        <label>
          <span className="field-label">Quiet feed age · <span className="tabular-nums">{formatDuration(pingAgeMin)}</span></span>
          <input
            type="range"
            min="0"
            max="120"
            step="5"
            value={pingAgeMin}
            onChange={(event) => setPingAgeMin(Number(event.target.value))}
            className="range-input mt-2 w-full accent-[var(--primary)]"
          />
          <span className="mt-1 flex justify-between text-[10px] tabular-nums text-[var(--text-muted)]"><span>0 min</span><span>120 min</span></span>
        </label>
        <div className="sm:col-span-2">
          <button type="button" onClick={applyDelay} disabled={isApplying || !activeTripId} className="secondary-button">
            {isApplying ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
            {isApplying ? "Applying…" : "Apply delay to AWS"}
          </button>
          {result ? <p role="status" className="mt-3 text-xs leading-5 text-[var(--text-secondary)]">{result}</p> : null}
          {error ? <p role="alert" className="error-banner mt-3">{error}</p> : null}
        </div>
      </div>
    </details>
  );
}