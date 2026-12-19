"use client";

import { ArrowRight, LoaderCircle, Luggage, Plus, RotateCcw, Sun, TrainFront, UserRound, UsersRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import SuggestInput from "@/components/SuggestInput";
import { STATION_SUGGESTIONS, TRAIN_SUGGESTIONS } from "@/data/routes";
import {
  applyScheduleAutofill,
  inferArrivesDayOffset,
  normalizeStation,
  resolveTrainSchedule,
} from "@/lib/trainSchedules";
import type { TrainSchedule } from "@/lib/trainSchedules";

export interface JourneyLeg {
  from: string;
  to: string;
  train: string;
  departure: string;
  arrival: string;
  arrivesDayOffset: 0 | 1;
  dirtyDeparts: boolean;
  dirtyArrives: boolean;
  lastAutofillKey: string;
}

export interface JourneyPlan {
  legs: JourneyLeg[];
  travelerProfile: "solo" | "heavy_luggage" | "family_elderly";
  nsgTier: "NSG-1" | "NSG-2" | "NSG-3" | "NSG-4+";
  alertEmail?: string;
  alertPhone?: string;
}

interface JourneyComposerProps {
  isStarting: boolean;
  error: string;
  onStart: (plan: JourneyPlan) => void;
}

const emptyLeg = (): JourneyLeg => ({
  from: "",
  to: "",
  train: "",
  departure: "",
  arrival: "",
  arrivesDayOffset: 0,
  dirtyDeparts: false,
  dirtyArrives: false,
  lastAutofillKey: "",
});

const travelerOptions = [
  { value: "solo", label: "Solo", icon: UserRound },
  { value: "heavy_luggage", label: "Luggage", icon: Luggage },
  { value: "family_elderly", label: "Family", icon: UsersRound },
] as const;

const JOURNEY_DRAFT_STORAGE_KEY = "fog_mode_journey_draft_v1";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJourneyLeg(value: unknown): value is JourneyLeg {
  return isRecord(value)
    && typeof value.from === "string"
    && typeof value.to === "string"
    && typeof value.train === "string"
    && typeof value.departure === "string"
    && typeof value.arrival === "string"
    && (value.arrivesDayOffset === 0 || value.arrivesDayOffset === 1)
    && typeof value.dirtyDeparts === "boolean"
    && typeof value.dirtyArrives === "boolean"
    && typeof value.lastAutofillKey === "string";
}

function isJourneyDraft(value: unknown): value is JourneyPlan {
  return isRecord(value)
    && Array.isArray(value.legs)
    && value.legs.length > 0
    && value.legs.every(isJourneyLeg)
    && (value.travelerProfile === "solo" || value.travelerProfile === "heavy_luggage" || value.travelerProfile === "family_elderly")
    && (value.nsgTier === "NSG-1" || value.nsgTier === "NSG-2" || value.nsgTier === "NSG-3" || value.nsgTier === "NSG-4+")
    && (value.alertEmail === undefined || typeof value.alertEmail === "string")
    && (value.alertPhone === undefined || typeof value.alertPhone === "string");
}

export function saveJourneyDraft(draft: JourneyPlan): void {
  if (typeof window === "undefined") return;

  try {
    const isBlank = draft.legs.length === 1
      && Object.values(draft.legs[0]).every((value) => value === "" || value === false || value === 0)
      && draft.travelerProfile === "solo"
      && draft.nsgTier === "NSG-1"
      && !draft.alertEmail
      && !draft.alertPhone;
    if (isBlank) {
      window.sessionStorage.removeItem(JOURNEY_DRAFT_STORAGE_KEY);
      return;
    }

    window.sessionStorage.setItem(JOURNEY_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Session storage can be unavailable in restricted browser contexts.
  }
}

function loadJourneyDraft(): JourneyPlan | null {
  if (typeof window === "undefined") return null;

  try {
    const storedDraft = window.sessionStorage.getItem(JOURNEY_DRAFT_STORAGE_KEY);
    if (!storedDraft) return null;
    const parsedDraft: unknown = JSON.parse(storedDraft);
    return isJourneyDraft(parsedDraft) ? parsedDraft : null;
  } catch {
    return null;
  }
}

function clearJourneyDraft(): void {
  if (typeof window === "undefined") return;

  try {
    window.sessionStorage.removeItem(JOURNEY_DRAFT_STORAGE_KEY);
  } catch {
    // Session storage can be unavailable in restricted browser contexts.
  }
}

function SegmentedChoices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; icon: typeof Sun }>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="field-label">{label}</legend>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label={label}>
        {options.map(({ value: option, label: optionLabel, icon: Icon }) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className="segmented-choice min-w-0"
          >
            <Icon size={15} aria-hidden="true" />
            <span className="truncate">{optionLabel}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function JourneyComposer({ isStarting, error, onStart }: JourneyComposerProps) {
  const [legs, setLegs] = useState<JourneyLeg[]>([emptyLeg()]);
  const [travelerProfile, setTravelerProfile] = useState<JourneyPlan["travelerProfile"]>("solo");
  const [nsgTier, setNsgTier] = useState<JourneyPlan["nsgTier"]>("NSG-1");
  const [alertEmail, setAlertEmail] = useState("");
  const [alertPhone, setAlertPhone] = useState("");
  const [isDraftLoaded, setIsDraftLoaded] = useState(false);
  const canAddLeg = Boolean(legs.at(-1)?.to.trim());

  useEffect(() => {
    const draft = loadJourneyDraft();
    if (draft) {
      // Hydrate only after mount to keep the server and initial client render consistent.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLegs(draft.legs);
      setTravelerProfile(draft.travelerProfile);
      setNsgTier(draft.nsgTier);
      setAlertEmail(draft.alertEmail ?? "");
      setAlertPhone(draft.alertPhone ?? "");
    }
    setIsDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (!isDraftLoaded) return;
    saveJourneyDraft({ legs, travelerProfile, nsgTier, alertEmail, alertPhone });
  }, [legs, travelerProfile, nsgTier, alertEmail, alertPhone, isDraftLoaded]);

  function applySchedules(nextLegs: JourneyLeg[]): JourneyLeg[] {
    return nextLegs.map((leg) => {
      const resolution = resolveTrainSchedule(leg);
      return applyScheduleAutofill(leg, resolution.schedule);
    });
  }

  function updateLeg(index: number, field: "from" | "to" | "train" | "departure" | "arrival", value: string) {
    setLegs((current) => {
      const updated = current.map((leg, legIndex) =>
        legIndex === index
          ? {
              ...leg,
              [field]: value,
              ...(field === "departure"
                ? { dirtyDeparts: true, arrivesDayOffset: inferArrivesDayOffset(value, leg.arrival) }
                : {}),
              ...(field === "arrival"
                ? { dirtyArrives: true, arrivesDayOffset: inferArrivesDayOffset(leg.departure, value) }
                : {}),
            }
          : leg,
      );
      for (let legIndex = 1; legIndex < updated.length; legIndex += 1) {
        updated[legIndex] = { ...updated[legIndex], from: updated[legIndex - 1].to };
      }
      return applySchedules(updated);
    });
  }

  function chooseSchedule(index: number, schedule: TrainSchedule) {
    setLegs((current) => {
      if (index > 0 && normalizeStation(current[index].from) !== normalizeStation(schedule.from)) return current;
      const updated = current.map((leg, legIndex) => legIndex === index
        ? {
            ...leg,
            train: schedule.trainNumber,
            from: index === 0 ? schedule.from : leg.from,
            to: schedule.to,
          }
        : leg);
      for (let legIndex = 1; legIndex < updated.length; legIndex += 1) {
        updated[legIndex] = { ...updated[legIndex], from: updated[legIndex - 1].to };
      }
      return applySchedules(updated);
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = alertEmail.trim().toLowerCase();
    const trimmedPhone = alertPhone.trim();
    saveJourneyDraft({ legs, travelerProfile, nsgTier, alertEmail, alertPhone });
    onStart({
      legs,
      travelerProfile,
      nsgTier,
      ...(normalizedEmail ? { alertEmail: normalizedEmail } : {}),
      ...(trimmedPhone ? { alertPhone: trimmedPhone } : {}),
    });
  }

  function handleClearForm() {
    setLegs([emptyLeg()]);
    setTravelerProfile("solo");
    setNsgTier("NSG-1");
    setAlertEmail("");
    setAlertPhone("");
    clearJourneyDraft();
  }

  return (
    <section className="mx-auto max-w-5xl">
      <div className="relative mb-7 overflow-hidden rounded-[1.65rem] bg-[var(--primary)] px-5 py-7 text-white shadow-[0_20px_55px_rgb(30_58_138/18%)] sm:mb-8 sm:px-9 sm:py-9">
        <div className="pointer-events-none absolute -right-10 -top-20 size-64 rounded-full border border-white/[0.07]" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-1 top-2 size-40 rounded-full border border-white/[0.06]" aria-hidden="true" />
        <div className="relative max-w-3xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#DBEAFE]">Travel with a little more ease</p>
          <h1 className="mt-3 text-[30px] font-semibold leading-[1.08] tracking-[-0.045em] sm:text-[42px]">
            A steadier way to make your connection.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-[#E2E8F0] sm:text-[15px]">
            Plan each train leg once. We’ll quietly watch the time between them.
          </p>
        </div>
      <div className="absolute bottom-7 right-9 hidden items-center gap-2 text-white/60 sm:flex" aria-hidden="true">
          <span className="size-1.5 rounded-full bg-white/50" />
          <span className="h-px w-14 bg-white/20" />
          <span className="size-2 rounded-full border border-white/55" />
          <span className="h-px w-14 bg-white/20" />
          <TrainFront size={17} strokeWidth={1.6} />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="surface-card min-w-0 p-4 sm:p-7">
        <div className="mb-5 flex items-center justify-between gap-3 border-b border-[var(--hairline)] pb-5 sm:mb-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">Your route</p>
            <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">We Build Your Train Journey</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleClearForm}
              disabled={isStarting}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw size={14} aria-hidden="true" /> Reset
            </button>
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--subtle)] text-[var(--text-secondary)]">
              <TrainFront size={19} aria-hidden="true" />
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {legs.map((leg, index) => {
            const resolution = resolveTrainSchedule(leg);
            const candidateSchedules = resolution.candidates.filter((schedule) =>
              index === 0 || normalizeStation(leg.from) === normalizeStation(schedule.from),
            );
            return (
            <fieldset key={index} className="leg-enter min-w-0 rounded-[1.15rem] border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5">
              <legend className="px-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)]">Leg {index + 1}</legend>
              <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                <SuggestInput
                  id={`leg-${index + 1}-from`}
                  label="From"
                  value={leg.from}
                  onChange={(value) => updateLeg(index, "from", value)}
                  suggestions={STATION_SUGGESTIONS}
                  placeholder="Station name or code"
                  readOnly={index > 0}
                />
                <SuggestInput
                  id={`leg-${index + 1}-to`}
                  label={index === 0 ? "Destination / junction" : "Destination"}
                  value={leg.to}
                  onChange={(value) => updateLeg(index, "to", value)}
                  suggestions={STATION_SUGGESTIONS}
                  placeholder="Station name or code"
                />
                <SuggestInput
                  id={`leg-${index + 1}-train`}
                  label="Train name / number"
                  value={leg.train}
                  onChange={(value) => updateLeg(index, "train", value)}
                  suggestions={TRAIN_SUGGESTIONS}
                  placeholder="Train name or number"
                  suggestionHint="Sample train suggestions · type any train"
                />
                {resolution.candidates.length > 1 && candidateSchedules.length > 0 ? (
                  <div className="sm:col-span-2" aria-label={`Choose a direction for leg ${index + 1}`}>
                    <p className="text-[11px] font-medium text-[var(--text-secondary)]">Choose the matching direction</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {candidateSchedules.map((schedule) => (
                        <button
                          key={`${schedule.trainNumber}-${schedule.from}-${schedule.to}`}
                          type="button"
                          onClick={() => chooseSchedule(index, schedule)}
                          className="min-h-11 rounded-full border border-[var(--hairline)] bg-[var(--subtle)] px-3 text-left text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--text-muted)] hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                        >
                          {schedule.trainNumber} · {schedule.from} → {schedule.to} · {schedule.departs}–{schedule.arrives}{schedule.arrivesDayOffset ? " +1d" : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-3">
                  <label className="min-w-0">
                    <span className="field-label">Departs</span>
                    <input
                      required
                      type="time"
                      aria-label={`Leg ${index + 1} departure time`}
                      value={leg.departure}
                      onChange={(event) => updateLeg(index, "departure", event.target.value)}
                      className="field-input tabular-nums"
                    />
                  </label>
                  <label className="min-w-0">
                    <span className="field-label">Arrives</span>
                    <input
                      required
                      type="time"
                      aria-label={`Leg ${index + 1} arrival time`}
                      value={leg.arrival}
                      onChange={(event) => updateLeg(index, "arrival", event.target.value)}
                      className="field-input tabular-nums"
                    />
                  </label>
                </div>
                {resolution.schedule ? (
                  <p className="sm:col-span-2 text-[10px] text-[var(--text-muted)]">
                    Auto-filled (editable) · sample timetable{leg.arrivesDayOffset ? " · arrives next day" : ""}
                  </p>
                ) : null}
              </div>
              {index > 0 ? (
                <button
                  type="button"
                  onClick={() => setLegs((current) => current.slice(0, -1))}
                  className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--subtle)] hover:text-[var(--red)]"
                  aria-label={`Remove leg ${index + 1}`}
                >
                  <X size={14} aria-hidden="true" /> Remove last leg
                </button>
              ) : null}
            </fieldset>
            );
          })}
        </div>

        {canAddLeg ? (
          <button
            type="button"
            onClick={() => setLegs((current) => [...current, { ...emptyLeg(), from: current.at(-1)?.to ?? "" }])}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-[var(--primary)] transition hover:bg-[var(--subtle)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
          >
            <Plus size={16} aria-hidden="true" /> Add connecting destination
          </button>
        ) : (
          <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">Enter a destination to add your next train and connection.</p>
        )}

        <div className="my-6 border-t border-[var(--hairline)]" />
        <div className="grid gap-5">
          <SegmentedChoices
            label="Traveling as"
            value={travelerProfile}
            options={travelerOptions}
            onChange={setTravelerProfile}
          />
        </div>

        <section className="mt-5 rounded-xl border border-[var(--hairline)] bg-[var(--subtle)] p-4 sm:p-5" aria-labelledby="alert-delivery-heading">
          <div>
            <h3 id="alert-delivery-heading" className="text-sm font-semibold text-[var(--text-primary)]">Alert delivery (optional)</h3>
            <p className="mt-1 text-[11px] leading-5 text-[var(--text-secondary)]">
              Optional: 1-tap SNS email confirmation for AMBER/RED changes. India +91 SMS stays deferred pending TRAI DLT setup; you can also share the /trip/&lt;id&gt; link.
            </p>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="min-w-0">
              <span className="field-label">Alert email</span>
              <input
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={alertEmail}
                onChange={(event) => setAlertEmail(event.target.value)}
                className="field-input min-h-11"
              />
            </label>
            <label className="min-w-0">
              <span className="field-label">Mobile number (SMS)</span>
              <input
                type="tel"
                autoComplete="tel"
                placeholder="+9198XXXXXXXX"
                value={alertPhone}
                onChange={(event) => setAlertPhone(event.target.value)}
                className="field-input min-h-11"
              />
            </label>
          </div>
        </section>

        <details className="group mt-5 rounded-xl border border-[var(--hairline)]">
          <summary className="drawer-summary min-h-12 cursor-pointer px-4 py-3 text-xs">
            <span>Station details</span>
            <span className="text-[11px] font-normal text-[var(--text-muted)]">Connection category</span>
          </summary>
          <div className="border-t border-[var(--hairline)] px-4 pb-4 pt-3">
            <label className="block max-w-xs">
              <span className="field-label">Station category at connection</span>
              <select
                value={nsgTier}
                onChange={(event) => setNsgTier(event.target.value as JourneyPlan["nsgTier"])}
                className="field-input"
              >
                <option value="NSG-1">NSG-1</option>
                <option value="NSG-2">NSG-2</option>
                <option value="NSG-3">NSG-3</option>
                <option value="NSG-4+">NSG-4+</option>
              </select>
            </label>
          </div>
        </details>

        <div className="mt-6 flex flex-col gap-3 border-t border-[var(--hairline)] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-sm text-xs leading-5 text-[var(--text-muted)]">
            Sample station and train suggestions · type any station or train.
          </p>
          <button type="submit" disabled={isStarting || legs.length < 2} className="primary-button w-full sm:w-auto">
            {isStarting ? <LoaderCircle className="animate-spin" size={17} aria-hidden="true" /> : null}
            {isStarting ? "Starting monitoring…" : "Start Monitoring"}
            {!isStarting ? <ArrowRight size={16} aria-hidden="true" /> : null}
          </button>
        </div>
        {legs.length < 2 ? (
          <p className="mt-2 text-right text-[11px] text-[var(--text-muted)]">Add at least one connecting train to start monitoring.</p>
        ) : null}
        {error ? <p role="alert" className="error-banner mt-4">{error}</p> : null}
      </form>
    </section>
  );
}