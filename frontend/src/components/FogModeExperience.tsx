"use client";

import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import CommuterStatus from "@/components/CommuterStatus";
import FeedbackPanel from "@/components/FeedbackPanel";
import Header from "@/components/Header";
import type { ApiConnectivity } from "@/components/Header";
import JourneyComposer, { saveJourneyDraft } from "@/components/JourneyComposer";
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
import type { SimulateDelayResponse, TravelerProfile, TravelerType } from "@/lib/api";
import { getAlertMessage, isTripActive } from "@/lib/journey";
import type { MonitoredTransfer } from "@/lib/journey";
import { getTransferScheduleMetadata } from "@/lib/trainSchedules";

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function alertMessage(sent: boolean, oldStatus: string, newStatus: string): string {
  return getAlertMessage(sent, oldStatus, newStatus);
}

function travelerTypeForProfile(profile: TravelerProfile): TravelerType {
  if (profile === "heavy_luggage") return "luggage";
  if (profile === "family_elderly") return "family";
  return "solo";
}

export default function FogModeExperience() {
  const [activeScreen, setActiveScreen] = useState<"plan" | "active">("plan");
  const [transfers, setTransfers] = useState<MonitoredTransfer[]>([]);
  const [isStarting, setIsStarting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [travelerProfile, setTravelerProfile] = useState<TravelerProfile>("solo");
  const [liveTripId, setLiveTripId] = useState<string>();
  const [simulatorTripId, setSimulatorTripId] = useState<string>();
  const [apiConnectivity, setApiConnectivity] = useState<ApiConnectivity>("checking");
  const [apiLatency, setApiLatency] = useState<number>();
  const [pageError, setPageError] = useState("");
  const [journeyRoute, setJourneyRoute] = useState("");
  const [copiedRescueTripId, setCopiedRescueTripId] = useState<string>();
  const [rescueCopyErrorTripId, setRescueCopyErrorTripId] = useState<string>();
  const activeCount = transfers.filter(({ trip }) => isTripActive(trip)).length;
  const latestRequestId = [...transfers].reverse().find(({ requestId }) => requestId)?.requestId;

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
    setTravelerProfile(plan.travelerProfile);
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
          route_legs: plan.legs.map((leg) => ({
            from: leg.from.trim(),
            to: leg.to.trim(),
            train_number: leg.train.trim(),
          })),
          leg1_arr: arrivingLeg.arrival,
          leg2_dep: connectingLeg.departure,
          traveler_profile: plan.travelerProfile,
          traveler_type: plan.travelerType,
          ...(plan.alertEmail ? { alert_email: plan.alertEmail } : {}),
          ...(plan.alertPhone ? { alert_phone: plan.alertPhone } : {}),
          schedule_metadata: getTransferScheduleMetadata(plan.legs, index),
        });
        createdTransfers.push({
          trip: created.trip,
          evaluation: created.evaluation,
          weather: created.weather,
          alertSummary: created.alert_summary,
          emailConfirmationSent: created.email_confirmation_sent,
          rescueUrl: created.rescue_url,
          dataSource: "dynamodb_stored",
          requestId: created.request_id,
          alertMessage: alertMessage(created.sns_alert_sent, "NEW", created.evaluation.status),
        });
      }
      setTransfers(createdTransfers);
      setJourneyRoute(`${plan.legs[0].from} → ${plan.legs.at(-1)?.to ?? ""}`);
      saveJourneyDraft(plan);
      setActiveScreen("active");
    } catch (error) {
      setTransfers(createdTransfers);
      if (createdTransfers.length > 0) {
        setJourneyRoute(`${plan.legs[0].from} → ${plan.legs.at(-1)?.to ?? ""}`);
        saveJourneyDraft(plan);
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
          weather: response.weather,
          alertSummary: response.alert_summary ?? transfer.alertSummary,
          rescueUrl: response.rescue_url ?? transfer.rescueUrl,
          dataSource: response.data_source,
          requestId: response.request_id ?? transfer.requestId,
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
            traveler_type: response.traveler_type,
            base_transfer_min: response.base_transfer_min,
            transfer_time_min: response.transfer_time_min,
            status: response.new_status,
            margin_min: response.evaluation.margin_min,
          },
          evaluation: response.evaluation,
          weather: response.weather,
          alertSummary: response.alert_summary ?? transfer.alertSummary,
          rescueUrl: response.rescue_url ?? transfer.rescueUrl,
          requestId: response.request_id ?? transfer.requestId,
          alertMessage: alertMessage(response.sns_alert_sent, response.old_status, response.new_status),
        };
      }));
      return response;
    } finally {
      setSimulatorTripId(undefined);
    }
  }

  async function syncWhatIfDelay(tripId: string, addedDelayMin: number): Promise<void> {
    const transfer = transfers.find(({ trip }) => trip.trip_id === tripId);
    if (!transfer) throw new Error("Could not find this monitored connection.");
    await applySimulatedDelay(
      tripId,
      transfer.trip.leg1_delay_min + addedDelayMin,
      transfer.trip.last_ping_age_min,
    );
  }

  async function changeTravelerProfile(profile: TravelerProfile) {
    if (profile === travelerProfile || activeCount === 0) return;
    setTravelerProfile(profile);
    setIsUpdatingProfile(true);
    setPageError("");
    const errors: string[] = [];
    for (const transfer of transfers.filter(({ trip }) => isTripActive(trip))) {
      try {
        const response = await simulateTripDelay({
          trip_id: transfer.trip.trip_id,
          leg1_delay_min: transfer.trip.leg1_delay_min,
          last_ping_age_min: transfer.trip.last_ping_age_min,
          traveler_profile: profile,
          traveler_type: travelerTypeForProfile(profile),
        });
        setTransfers((current) => current.map((item) => item.trip.trip_id === transfer.trip.trip_id
          ? {
              ...item,
              trip: {
                ...item.trip,
                traveler_profile: profile,
                traveler_type: response.traveler_type,
                base_transfer_min: response.base_transfer_min,
                transfer_time_min: response.transfer_time_min,
                status: response.new_status,
                margin_min: response.evaluation.margin_min,
              },
              evaluation: response.evaluation,
              weather: response.weather,
              alertSummary: response.alert_summary ?? item.alertSummary,
              rescueUrl: response.rescue_url ?? item.rescueUrl,
              requestId: response.request_id ?? item.requestId,
              alertMessage: alertMessage(response.sns_alert_sent, response.old_status, response.new_status),
            }
          : item,
        ));
      } catch (error) {
        errors.push(`${transfer.trip.junction}: ${readableError(error)}`);
      }
    }
    if (errors.length > 0) setPageError(`Some traveler settings could not be updated. ${errors.join(" · ")}`);
    setIsUpdatingProfile(false);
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
              alertSummary: response.alert_summary ?? item.alertSummary,
              rescueUrl: response.rescue_url ?? item.rescueUrl,
              evaluation: {
                ...item.evaluation,
                status: response.status,
                reach_probability_pct: 0,
                action: "Monitoring ended. No live reach estimate is available.",
              },
              requestId: response.request_id ?? item.requestId,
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

  async function copyRescueLink(transfer: MonitoredTransfer) {
    const rescuePath = transfer.rescueUrl || `/trip/${encodeURIComponent(transfer.trip.trip_id)}`;
    const rescueLink = new URL(rescuePath, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(rescueLink);
      setCopiedRescueTripId(transfer.trip.trip_id);
      setRescueCopyErrorTripId(undefined);
    } catch {
      setCopiedRescueTripId(undefined);
      setRescueCopyErrorTripId(transfer.trip.trip_id);
    }
  }

  function planAnotherJourney() {
    setActiveScreen("plan");
    setTransfers([]);
    setPageError("");
    setJourneyRoute("");
  }

  return (
    <div className="relative isolate min-h-screen w-full min-w-0 overflow-x-hidden text-[var(--text-primary)]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage: 'url("/Vande_Bharat_image.jpg")',
          backgroundSize: "cover",
          backgroundPosition: "center 40%",
          backgroundRepeat: "no-repeat",
          opacity: 0.45,
          filter: "grayscale(5%) contrast(1.05)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background: "linear-gradient(to bottom, rgba(248,250,252,0.12) 0%, rgba(248,250,252,0.42) 55%, rgba(248,250,252,0.72) 100%)",
        }}
      />
      <div className="relative z-10 flex min-h-screen w-full min-w-0 flex-col">
        <Header compact={activeScreen === "active"} />

        <main id="main" className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pb-10 pt-6 sm:px-8 sm:pt-9">
          {activeScreen === "plan" ? (
            <JourneyComposer isStarting={isStarting} error={pageError} onStart={startMonitoring} />
          ) : (
          <section className="mx-auto max-w-4xl">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={planAnotherJourney} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]">
                <ArrowLeft size={16} aria-hidden="true" /> New journey
              </button>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button type="button" onClick={stopMonitoring} disabled={isStopping || activeCount === 0} className="secondary-button min-h-11">
                  {isStopping ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
                  Stop monitoring
                </button>
              </div>
            </div>

            <div className="mb-7 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0">
                <p className="eyebrow">The journey ahead</p>
                <h1 className="mt-2 text-3xl font-semibold tracking-[-0.045em] text-[var(--text-primary)] sm:text-[38px]">Your connections</h1>
                <p className="mt-2 break-words text-sm text-[var(--text-secondary)] [overflow-wrap:anywhere]">{journeyRoute}</p>
              </div>
            </div>

            {pageError ? <p role="alert" className="error-banner mb-4">{pageError}</p> : null}
            {transfers.some(({ emailConfirmationSent }) => emailConfirmationSent) ? (
              <p role="status" className="mb-4 rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3 text-sm leading-6 text-[var(--text-secondary)]">
                Check your inbox and click &apos;Confirm subscription&apos; from AWS Notifications to activate AMBER/RED email alerts for this trip.
              </p>
            ) : null}
            <fieldset className="mb-5">
              <legend className="field-label">Traveling as</legend>
              <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Traveler profile">
                {([
                  ["solo", "Solo"],
                  ["heavy_luggage", "Luggage"],
                  ["family_elderly", "Family"],
                ] as const).map(([profile, label]) => (
                  <button
                    key={profile}
                    type="button"
                    aria-pressed={travelerProfile === profile}
                    disabled={isUpdatingProfile || activeCount === 0}
                    onClick={() => changeTravelerProfile(profile)}
                    className="segmented-choice min-h-11 min-w-0"
                  >
                    {label}
                  </button>
                ))}
              </div>
              {isUpdatingProfile ? <p className="mt-2 text-xs text-[var(--text-secondary)]">Updating connection estimates…</p> : null}
            </fieldset>
            <div className="space-y-4">
              {transfers.map((transfer, index) => (
                <CommuterStatus
                  key={transfer.trip.trip_id}
                  transfer={transfer}
                  index={index}
                  isCheckingLive={liveTripId === transfer.trip.trip_id}
                  isSyncingDelay={simulatorTripId === transfer.trip.trip_id}
                  onCheckLive={checkLiveStatus}
                  onSyncDelay={syncWhatIfDelay}
                />
              ))}
            </div>

            <details className="drawer-card group mt-5">
              <summary className="drawer-summary min-h-12">
                <span>Details &amp; Demo</span>
                <ChevronDown size={16} className="transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="space-y-4 border-t border-[var(--hairline)] px-4 py-4 sm:p-5">
                <div className="space-y-3">
                  {transfers.map((transfer) => {
                    const summary = transfer.alertSummary;
                    const email = summary?.alert_email_masked ?? summary?.email;
                    const phone = summary?.alert_phone_masked ?? summary?.phone;
                    const emailStatus = summary?.email_status ?? "not configured";
                    const smsStatus = summary?.sms_status ?? summary?.phone_status ?? "not configured";
                    const isCopied = copiedRescueTripId === transfer.trip.trip_id;
                    const copyFailed = rescueCopyErrorTripId === transfer.trip.trip_id;

                    return (
                      <section key={transfer.trip.trip_id} className="rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-xs font-semibold text-[var(--text-primary)]">Alert delivery · {transfer.trip.junction}</h3>
                            {summary ? (
                              <div className="mt-2 grid gap-2 text-[11px] text-[var(--text-secondary)] sm:grid-cols-2">
                                <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                                  Email: {email || "Not provided"} <span className="text-[var(--text-muted)]">· {emailStatus.replace(/_/g, " ")}</span>
                                </p>
                                <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                                  SMS: {phone || "Not provided"} <span className="text-[var(--text-muted)]">· {smsStatus.replace(/_/g, " ")}</span>
                                </p>
                              </div>
                            ) : (
                              <p className="mt-2 text-[11px] text-[var(--text-muted)]">Alert delivery details were not returned.</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void copyRescueLink(transfer)}
                            className="secondary-button min-h-11 shrink-0"
                          >
                            {isCopied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                            {isCopied ? "Copied rescue link" : "Copy rescue link"}
                          </button>
                        </div>
                        {copyFailed ? (
                          <p role="status" className="mt-2 text-[11px] text-[var(--red)]">Could not copy the link. Check browser clipboard permissions and try again.</p>
                        ) : null}
                      </section>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3" aria-live="polite">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                    <span className={`size-2 rounded-full ${apiConnectivity === "online" ? "bg-[var(--green)]" : apiConnectivity === "offline" ? "bg-[var(--red)]" : "animate-pulse bg-[var(--amber)]"}`} aria-hidden="true" />
                    <span>{apiConnectivity === "online" ? "AWS reachable" : apiConnectivity === "offline" ? "AWS unavailable" : "Checking AWS"}</span>
                    <span className="tabular-nums">ap-south-1 · {apiLatency === undefined ? "—" : `${apiLatency} ms`}</span>
                  </div>
                  <p className="max-w-full break-all text-[10px] text-[var(--text-muted)]">
                    Request ID: <span className="font-mono">{latestRequestId ?? "Not returned by API"}</span>
                  </p>
                </div>
                <div className="space-y-3">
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
                  <SimulatorPanel transfers={transfers} isApplying={simulatorTripId !== undefined} onApply={applySimulatedDelay} />
                ) : null}
                {transfers.length > 0 ? <FeedbackPanel transfers={transfers} /> : null}
                <p className="text-[10px] leading-5 text-[var(--text-muted)]">
                  Curated winter-fog priors are planning estimates, not live official train statistics. Live checks run only when requested.
                </p>
              </div>
            </details>
          </section>
          )}
        </main>

        <footer className="w-full min-w-0 border-t border-[var(--hairline)] bg-[var(--surface)]">
          <p className="mx-auto flex max-w-6xl items-start gap-2 px-4 py-4 text-xs leading-5 text-[var(--text-muted)] sm:px-8">
            <ArrowRight className="mt-0.5 shrink-0" size={13} aria-hidden="true" />
            Fog Mode is a planning aid. Always confirm live details with official Indian Railways and NTES sources.
          </p>
        </footer>
      </div>
    </div>
  );
}