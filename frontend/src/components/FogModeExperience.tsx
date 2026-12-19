"use client";

import { ArrowLeft, ArrowRight, LoaderCircle, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import FeedbackPanel from "@/components/FeedbackPanel";
import Header from "@/components/Header";
import type { ApiConnectivity } from "@/components/Header";
import JourneyComposer from "@/components/JourneyComposer";
import type { JourneyPlan } from "@/components/JourneyComposer";
import SimulatorPanel from "@/components/SimulatorPanel";
import TransferPass from "@/components/TransferPass";
import {
  checkApiReachability,
  createTrip,
  getTripStatus,
  simulateTripDelay,
  stopTrip,
} from "@/lib/api";
import type { SimulateDelayResponse } from "@/lib/api";
import { getAlertMessage, isTripActive } from "@/lib/journey";
import type { MonitoredTransfer } from "@/lib/journey";

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function alertMessage(sent: boolean, oldStatus: string, newStatus: string): string {
  return getAlertMessage(sent, oldStatus, newStatus);
}

export default function FogModeExperience() {
  const [activeScreen, setActiveScreen] = useState<"plan" | "active">("plan");
  const [transfers, setTransfers] = useState<MonitoredTransfer[]>([]);
  const [isStarting, setIsStarting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [liveTripId, setLiveTripId] = useState<string>();
  const [simulatorTripId, setSimulatorTripId] = useState<string>();
  const [apiConnectivity, setApiConnectivity] = useState<ApiConnectivity>("checking");
  const [apiLatency, setApiLatency] = useState<number>();
  const [pageError, setPageError] = useState("");
  const [journeyRoute, setJourneyRoute] = useState("");
  const activeCount = transfers.filter(({ trip }) => isTripActive(trip)).length;

  useEffect(() => {
    let isMounted = true;
    checkApiReachability().then((result) => {
      if (!isMounted) return;
      setApiConnectivity(result.reachable ? "online" : "offline");
      setApiLatency(result.latencyMs ?? undefined);
    });
    return () => { isMounted = false; };
  }, []);

  async function startMonitoring(plan: JourneyPlan) {
    setPageError("");
    if (plan.legs.length < 2) {
      setPageError("Add a connecting train to start monitoring a transfer.");
      return;
    }
    if (plan.legs.some((leg) => !leg.from.trim() || !leg.to.trim() || !leg.train.trim() || !leg.departure || !leg.arrival)) {
      setPageError("Complete every train, station, departure, and arrival field before starting.");
      return;
    }

    setIsStarting(true);
    const createdTransfers: MonitoredTransfer[] = [];
    try {
      for (let index = 0; index < plan.legs.length - 1; index += 1) {
        const arrivingLeg = plan.legs[index];
        const connectingLeg = plan.legs[index + 1];
        const created = await createTrip({
          junction: arrivingLeg.to.trim(),
          nsg_tier: plan.nsgTier,
          leg1_train: arrivingLeg.train.trim(),
          leg2_train: connectingLeg.train.trim(),
          leg1_arr: arrivingLeg.arrival,
          leg2_dep: connectingLeg.departure,
          traveler_profile: plan.travelerProfile,
        });
        createdTransfers.push({
          trip: created.trip,
          evaluation: created.evaluation,
          dataSource: "dynamodb_stored",
          alertMessage: alertMessage(created.sns_alert_sent, "NEW", created.evaluation.status),
        });
      }
      setTransfers(createdTransfers);
      setJourneyRoute(`${plan.legs[0].from} → ${plan.legs.at(-1)?.to ?? ""}`);
      setActiveScreen("active");
    } catch (error) {
      setTransfers(createdTransfers);
      if (createdTransfers.length > 0) {
        setJourneyRoute(`${plan.legs[0].from} → ${plan.legs.at(-1)?.to ?? ""}`);
        setActiveScreen("active");
        setPageError(`Monitoring started for ${createdTransfers.length} connection(s), but another could not be created: ${readableError(error)}`);
      } else {
        setPageError(readableError(error));
      }
    } finally {
      setIsStarting(false);
    }
  }

  async function checkLiveStatus(tripId: string) {
    setLiveTripId(tripId);
    setTransfers((current) => current.map((transfer) =>
      transfer.trip.trip_id === tripId ? { ...transfer, liveError: undefined } : transfer,
    ));
    try {
      const response = await getTripStatus(tripId, true);
      setTransfers((current) => current.map((transfer) => {
        if (transfer.trip.trip_id !== tripId) return transfer;
        return {
          ...transfer,
          trip: response.trip,
          evaluation: response.evaluation,
          dataSource: response.data_source,
          alertMessage: alertMessage(
            response.sns_alert_sent ?? false,
            transfer.evaluation.status,
            response.evaluation.status,
          ),
        };
      }));
    } catch (error) {
      setTransfers((current) => current.map((transfer) =>
        transfer.trip.trip_id === tripId ? { ...transfer, liveError: readableError(error) } : transfer,
      ));
    } finally {
      setLiveTripId(undefined);
    }
  }

  async function applySimulatedDelay(
    tripId: string,
    delayMin: number,
    pingAgeMin: number,
  ): Promise<SimulateDelayResponse> {
    const currentTransfer = transfers.find(({ trip }) => trip.trip_id === tripId);
    if (!currentTransfer) throw new Error("Choose an active transfer to simulate.");
    setSimulatorTripId(tripId);
    try {
      const response = await simulateTripDelay({
        trip_id: tripId,
        leg1_delay_min: delayMin,
        last_ping_age_min: pingAgeMin,
      });
      setTransfers((current) => current.map((transfer) => {
        if (transfer.trip.trip_id !== tripId) return transfer;
        return {
          ...transfer,
          trip: {
            ...transfer.trip,
            leg1_delay_min: delayMin,
            last_ping_age_min: pingAgeMin,
            status: response.new_status,
            margin_min: response.evaluation.margin_min,
          },
          evaluation: response.evaluation,
          alertMessage: alertMessage(response.sns_alert_sent, response.old_status, response.new_status),
        };
      }));
      return response;
    } finally {
      setSimulatorTripId(undefined);
    }
  }

  async function stopMonitoring() {
    setIsStopping(true);
    setPageError("");
    const errors: string[] = [];
    for (const transfer of transfers.filter(({ trip }) => isTripActive(trip))) {
      try {
        const response = await stopTrip(transfer.trip.trip_id);
        setTransfers((current) => current.map((item) => item.trip.trip_id === response.trip_id
          ? {
              ...item,
              trip: { ...item.trip, active: response.active, status: response.status },
              evaluation: { ...item.evaluation, status: response.status },
            }
          : item,
        ));
      } catch (error) {
        errors.push(`${transfer.trip.junction}: ${readableError(error)}`);
      }
    }
    if (errors.length > 0) setPageError(`Could not stop every transfer. ${errors.join(" · ")}`);
    setIsStopping(false);
  }

  function planAnotherJourney() {
    setActiveScreen("plan");
    setTransfers([]);
    setPageError("");
    setJourneyRoute("");
  }

  return (
    <div className="flex min-h-screen w-full min-w-0 flex-col overflow-x-hidden bg-[#f6f7f9] text-[#0b1220]">
      <Header connectivity={apiConnectivity} latencyMs={apiLatency} />

      <main id="main" className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pb-10 pt-6 sm:px-8 sm:pt-9">
        {activeScreen === "plan" ? (
          <JourneyComposer isStarting={isStarting} error={pageError} onStart={startMonitoring} />
        ) : (
          <section className="mx-auto max-w-4xl">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={planAnotherJourney} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-[#566176] transition hover:text-[#0b1220] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#52617a]">
                <ArrowLeft size={16} aria-hidden="true" /> New journey
              </button>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#e5e8ed] bg-white px-3 text-[10px] font-medium text-[#687386] sm:text-xs" aria-live="polite">
                  <span className={`size-2 rounded-full ${apiConnectivity === "online" ? "bg-emerald-500" : apiConnectivity === "offline" ? "bg-rose-500" : "animate-pulse bg-amber-400"}`} aria-hidden="true" />
                  ap-south-1 · {apiLatency === undefined ? "—" : `${apiLatency} ms`}
                </span>
                <button type="button" onClick={stopMonitoring} disabled={isStopping || activeCount === 0} className="secondary-button">
                  {isStopping ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
                  Stop Monitoring
                </button>
              </div>
            </div>

            <div className="mb-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0">
                <p className="eyebrow">The journey ahead</p>
                <h1 className="mt-2 text-3xl font-semibold tracking-[-0.045em] text-[#111b2d] sm:text-[38px]">Your connections</h1>
                <p className="mt-2 break-words text-sm text-[#687386] [overflow-wrap:anywhere]">{journeyRoute}</p>
              </div>
              <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[#e5e8ed] bg-white px-3.5 py-2 text-xs font-medium text-[#596579]">
                <span className={`size-2 rounded-full ${activeCount > 0 ? "animate-pulse bg-emerald-500" : "bg-[#9aa2af]"}`} aria-hidden="true" />
                {activeCount > 0 ? `Monitoring ${activeCount} of ${transfers.length} transfers` : "Monitoring stopped"}
              </span>
            </div>

            {pageError ? <p role="alert" className="error-banner mb-4">{pageError}</p> : null}
            <div className="space-y-4">
              {transfers.map((transfer, index) => (
                <TransferPass
                  key={transfer.trip.trip_id}
                  transfer={transfer}
                  index={index}
                  isCheckingLive={liveTripId === transfer.trip.trip_id}
                  onCheckLive={checkLiveStatus}
                />
              ))}
            </div>

            {activeCount > 0 ? (
              <div className="mt-5 space-y-3">
                <SimulatorPanel transfers={transfers} isApplying={simulatorTripId !== undefined} onApply={applySimulatedDelay} />
                <FeedbackPanel transfers={transfers} />
              </div>
            ) : transfers.length > 0 ? (
              <div className="mt-5">
                <FeedbackPanel transfers={transfers} />
              </div>
            ) : null}
            <p className="mt-6 flex items-start gap-2 text-xs leading-5 text-[#7d8798]">
              <ShieldCheck className="mt-0.5 shrink-0" size={14} aria-hidden="true" />
              Live checks happen only when you ask for them. Fog Mode is not affiliated with Indian Railways.
            </p>
          </section>
        )}
      </main>

      <footer className="w-full min-w-0 border-t border-[#e5e8ed] bg-white/70">
        <p className="mx-auto flex max-w-6xl items-start gap-2 px-4 py-4 text-xs leading-5 text-[#7d8798] sm:px-8">
          <ArrowRight className="mt-0.5 shrink-0" size={13} aria-hidden="true" />
          Fog Mode is a planning aid. Always confirm live details with official Indian Railways and NTES sources.
        </p>
      </footer>
    </div>
  );
}