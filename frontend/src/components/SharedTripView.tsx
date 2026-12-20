"use client";

import { ArrowLeft, Check, Copy, LoaderCircle, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import CommuterStatus from "@/components/CommuterStatus";
import Header from "@/components/Header";
import type { MonitoredTransfer } from "@/lib/journey";
import { getAlertMessage } from "@/lib/journey";
import { getTripStatus, simulateTripDelay } from "@/lib/api";
import type { TripStatusResponse } from "@/lib/api";

interface SharedTripViewProps {
  tripId: string;
}

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : "Could not load this trip status.";
}

function toMonitoredTransfer(response: TripStatusResponse, previous?: MonitoredTransfer): MonitoredTransfer {
  return {
    trip: response.trip,
    evaluation: response.evaluation,
    weather: response.weather,
    alertSummary: response.alert_summary ?? previous?.alertSummary,
    rescueUrl: response.rescue_url ?? previous?.rescueUrl,
    dataSource: response.data_source,
    requestId: response.request_id ?? previous?.requestId,
    alertMessage: getAlertMessage(
      response.sns_alert_sent ?? false,
      previous?.evaluation.status ?? "NEW",
      response.evaluation.status,
    ),
  };
}

export default function SharedTripView({ tripId }: SharedTripViewProps) {
  const validTripId = tripId.trim();
  const [transfer, setTransfer] = useState<MonitoredTransfer>();
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isCheckingLive, setIsCheckingLive] = useState(false);
  const [isSyncingDelay, setIsSyncingDelay] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const statusRequestRef = useRef<AbortController | null>(null);

  async function copyTripLink() {
    try {
      const link = new URL(`/trip/${encodeURIComponent(tripId)}`, window.location.origin).toString();
      await navigator.clipboard.writeText(link);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("failed");
    }
  }

  async function loadStatus(live = true) {
    if (!validTripId) return;

    const controller = new AbortController();
    statusRequestRef.current?.abort();
    statusRequestRef.current = controller;
    setError("");
    setIsCheckingLive(true);
    try {
      const response = await getTripStatus(validTripId, live, controller.signal);
      if (!response || controller.signal.aborted) return;
      setTransfer((previous) => toMonitoredTransfer(response, previous));
    } catch (loadError) {
      if (!controller.signal.aborted) setError(readableError(loadError));
    } finally {
      if (statusRequestRef.current === controller) {
        statusRequestRef.current = null;
        setIsCheckingLive(false);
      }
    }
  }

  useEffect(() => {
    if (!validTripId) return;

    const controller = new AbortController();
    statusRequestRef.current?.abort();
    statusRequestRef.current = controller;
    getTripStatus(validTripId, false, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted && response) {
          setTransfer((previous) => toMonitoredTransfer(response, previous));
        }
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(readableError(loadError));
      })
      .finally(() => {
        if (statusRequestRef.current === controller) {
          statusRequestRef.current = null;
          setIsLoading(false);
        }
      });
    return () => {
      statusRequestRef.current?.abort();
      statusRequestRef.current = null;
    };
  }, [validTripId]);

  async function syncWhatIfDelay(targetTripId: string, addedDelayMin: number): Promise<void> {
    if (!transfer || transfer.trip.trip_id !== targetTripId) throw new Error("This trip is not ready to update yet.");
    setIsSyncingDelay(true);
    try {
      const response = await simulateTripDelay({
        trip_id: targetTripId,
        leg1_delay_min: transfer.trip.leg1_delay_min + addedDelayMin,
        last_ping_age_min: transfer.trip.last_ping_age_min,
      });
      setTransfer((previous) => previous ? {
        ...previous,
        trip: {
          ...previous.trip,
          leg1_delay_min: transfer.trip.leg1_delay_min + addedDelayMin,
          last_ping_age_min: transfer.trip.last_ping_age_min,
          status: response.new_status,
          margin_min: response.evaluation.margin_min,
        },
        evaluation: response.evaluation,
        weather: response.weather,
        alertSummary: response.alert_summary ?? previous.alertSummary,
        rescueUrl: response.rescue_url ?? previous.rescueUrl,
        requestId: response.request_id ?? previous.requestId,
        alertMessage: getAlertMessage(response.sns_alert_sent, response.old_status, response.new_status),
      } : previous);
    } finally {
      setIsSyncingDelay(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full min-w-0 flex-col overflow-x-hidden bg-[var(--canvas)] text-[var(--text-primary)]">
      <Header />
      <main id="main" className="mx-auto w-full min-w-0 max-w-4xl flex-1 px-4 pb-10 pt-6 sm:px-8 sm:pt-9">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          <ArrowLeft size={16} aria-hidden="true" /> Fog Mode home
        </Link>
        <div className="mb-5 mt-5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Shared journey status</p>
            <h1 className="mt-2 break-all text-2xl font-semibold tracking-[-0.04em] text-[var(--text-primary)] [overflow-wrap:anywhere] sm:text-3xl">Trip check</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyTripLink()} className="secondary-button min-h-11">
              {copyState === "copied" ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              <span aria-live="polite" aria-atomic="true">{copyState === "copied" ? "Copied!" : "Copy link"}</span>
            </button>
            {transfer ? (
              <button type="button" onClick={() => void loadStatus()} disabled={isCheckingLive || isLoading} className="secondary-button min-h-11">
                {isCheckingLive ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />}
                {isCheckingLive ? "Checking…" : "Check live status"}
              </button>
            ) : null}
          </div>
        </div>
        {copyState === "failed" ? <p role="status" className="mb-4 text-xs text-[var(--text-secondary)]">Could not copy the link. You can copy it from the address bar.</p> : null}
        {!validTripId ? <p role="alert" className="error-banner mb-4">A valid trip ID is required to load this journey.</p> : null}
        {validTripId && isLoading && !transfer ? (
          <div role="status" className="surface-card flex min-h-32 items-center justify-center gap-3 p-6 text-sm text-[var(--text-secondary)]">
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> Loading trip status…
          </div>
        ) : null}
        {error ? <p role="alert" className="error-banner mb-4">{error}</p> : null}
        {transfer ? (
          <CommuterStatus
            transfer={transfer}
            index={0}
            isCheckingLive={isCheckingLive}
            isSyncingDelay={isSyncingDelay}
            onCheckLive={() => void loadStatus()}
            onSyncDelay={syncWhatIfDelay}
          />
        ) : null}
        {validTripId && !isLoading && !transfer && !error ? <p className="error-banner">This shared trip could not be found.</p> : null}
      </main>
      <footer className="w-full min-w-0 border-t border-[var(--hairline)] bg-[var(--surface)]">
        <p className="mx-auto max-w-4xl px-4 py-4 text-xs leading-5 text-[var(--text-muted)] sm:px-8">
          Fog Mode is a planning aid. Always confirm live details with official Indian Railways and NTES sources.
        </p>
      </footer>
    </div>
  );
}