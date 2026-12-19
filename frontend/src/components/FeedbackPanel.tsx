"use client";

import { Check, ChevronDown, LoaderCircle, MessageSquareText } from "lucide-react";
import { useState } from "react";
import type { FormEvent } from "react";
import { submitFeedback } from "@/lib/api";
import type { MonitoredTransfer } from "@/lib/journey";

interface FeedbackPanelProps {
  transfers: MonitoredTransfer[];
}

interface FeedbackDraft {
  actualDelay: number | "";
  recovered: number | "";
  walkTime: number | "";
  crowd: "Quiet" | "Busy" | "Packed" | "";
  dayType: "weekday" | "weekend" | "holiday" | "";
  madeConnection?: boolean;
}

export default function FeedbackPanel({ transfers }: FeedbackPanelProps) {
  const [tripId, setTripId] = useState(transfers[0]?.trip.trip_id ?? "");
  const selected = transfers.find(({ trip }) => trip.trip_id === tripId) ?? transfers[0];
  const [drafts, setDrafts] = useState<Record<string, Partial<FeedbackDraft>>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const draft = selected ? drafts[selected.trip.trip_id] : undefined;
  const actualDelay = draft?.actualDelay ?? selected?.trip.leg1_delay_min ?? 0;
  const recovered = draft?.recovered ?? 0;
  const walkTime = draft?.walkTime ?? selected?.evaluation.walk_time_min ?? 0;
  const crowd = draft?.crowd ?? "";
  const dayType = draft?.dayType ?? "";
  const madeConnection = draft?.madeConnection;

  function updateDraft(changes: Partial<FeedbackDraft>) {
    if (!selected) return;
    setDrafts((current) => ({
      ...current,
      [selected.trip.trip_id]: { ...current[selected.trip.trip_id], ...changes },
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !crowd || !dayType || madeConnection === undefined) return;
    setIsSubmitting(true);
    setMessage("");
    setError("");
    try {
      await submitFeedback({
        trip_id: selected.trip.trip_id,
        actual_delay_min: Number(actualDelay),
        recovered_min: Number(recovered),
        walk_time_min: Number(walkTime),
        crowd_level: crowd,
        day_type: dayType,
        made_connection: madeConnection,
      });
      setMessage("Thanks — your real journey outcome is saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this outcome.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <details className="drawer-card group">
      <summary className="drawer-summary">
        <span className="inline-flex items-center gap-2.5"><MessageSquareText size={16} aria-hidden="true" /> Log journey outcome</span>
        <ChevronDown size={16} className="transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      <form onSubmit={handleSubmit} className="grid gap-4 border-t border-[var(--hairline)] px-4 py-4 sm:grid-cols-2 sm:p-5">
        {transfers.length > 1 ? (
          <label className="sm:col-span-2">
            <span className="field-label">Connection</span>
            <select value={tripId} onChange={(event) => setTripId(event.target.value)} className="field-input">
              {transfers.map(({ trip }, index) => (
                <option key={trip.trip_id} value={trip.trip_id}>Connection {index + 1} · {trip.leg1_train} at {trip.junction}</option>
              ))}
            </select>
          </label>
        ) : null}

        <label>
          <span className="field-label">Actual train delay · min</span>
          <input required type="number" min="0" step="1" value={actualDelay} onChange={(event) => updateDraft({ actualDelay: event.target.value === "" ? "" : Number(event.target.value) })} className="field-input tabular-nums" />
        </label>
        <label>
          <span className="field-label">Delay recovered · min</span>
          <input required type="number" min="0" step="1" value={recovered} onChange={(event) => updateDraft({ recovered: event.target.value === "" ? "" : Number(event.target.value) })} className="field-input tabular-nums" />
        </label>
        <label>
          <span className="field-label">Station walk · min</span>
          <input required type="number" min="0" step="1" value={walkTime} onChange={(event) => updateDraft({ walkTime: event.target.value === "" ? "" : Number(event.target.value) })} className="field-input tabular-nums" />
        </label>
        <fieldset>
          <legend className="field-label">Station crowd</legend>
          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Station crowd">
            {(["Quiet", "Busy", "Packed"] as const).map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={crowd === level}
                onClick={() => updateDraft({ crowd: level })}
                className="segmented-choice min-w-0 px-2"
              >
                {crowd === level ? <Check size={13} aria-hidden="true" /> : null}
                {level}
              </button>
            ))}
          </div>
        </fieldset>

        <label>
          <span className="field-label">Travel day</span>
          <select required value={dayType} onChange={(event) => updateDraft({ dayType: event.target.value as FeedbackDraft["dayType"] })} className="field-input">
            <option value="">Choose day type</option>
            <option value="weekday">Weekday</option>
            <option value="weekend">Weekend</option>
            <option value="holiday">Holiday</option>
          </select>
        </label>
        <fieldset>
          <legend className="field-label">Made your connection?</legend>
          <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Connection outcome">
            <button type="button" aria-pressed={madeConnection === true} onClick={() => updateDraft({ madeConnection: true })} className="segmented-choice">
              {madeConnection === true ? <Check size={13} aria-hidden="true" /> : null} Made it
            </button>
            <button type="button" aria-pressed={madeConnection === false} onClick={() => updateDraft({ madeConnection: false })} className="segmented-choice">
              {madeConnection === false ? <Check size={13} aria-hidden="true" /> : null} Missed
            </button>
          </div>
        </fieldset>

        <div className="sm:col-span-2">
          <button type="submit" disabled={isSubmitting || !selected || !crowd || !dayType || madeConnection === undefined} className="secondary-button">
            {isSubmitting ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
            {isSubmitting ? "Saving…" : "Save journey outcome"}
          </button>
          <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">Your connection’s train and station are attached automatically.</p>
          {message ? <p role="status" className="mt-2 text-xs text-[var(--green)]">{message}</p> : null}
          {error ? <p role="alert" className="error-banner mt-2">{error}</p> : null}
        </div>
      </form>
    </details>
  );
}