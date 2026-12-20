"use client";

import { ArrowRight, ChevronDown, LoaderCircle, Luggage, Plus, RotateCcw, Sparkles, Sun, TrainFront, UserRound, UsersRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { getTrainsBetween } from "@/lib/api";
import type { RailRadarTrain, TrainsBetweenResponse } from "@/lib/api";
import StationAutocomplete from "@/components/StationAutocomplete";
import TrainAutocomplete from "@/components/TrainAutocomplete";
import { FALLBACK_AUTOCOMPLETE_DATA, loadAutocompleteData } from "@/lib/autocompleteData";
import type { AutocompleteData } from "@/lib/autocompleteData";
import { getJourneyRouteIssues, normalizeTrainIdentity } from "@/lib/journeyValidation";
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
  selectedTrainName?: string;
}

export interface JourneyPlan {
  legs: JourneyLeg[];
  journeyDate: string;
  travelerProfile: "solo" | "heavy_luggage" | "family_elderly";
  travelerType: "solo" | "luggage" | "family";
  nsgTier: "NSG-1" | "NSG-2" | "NSG-3" | "NSG-4+";
  alertEmail?: string;
  alertPhone?: string;
}

type StoredJourneyDraft = Omit<JourneyPlan, "travelerType" | "journeyDate"> & {
  travelerType?: JourneyPlan["travelerType"];
  journeyDate?: string;
};

interface TrainLookupState {
  trains: RailRadarTrain[];
  loading: boolean;
  message?: string | null;
  source?: TrainsBetweenResponse["source"];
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
  { value: "heavy_luggage", label: "Heavy luggage", icon: Luggage },
  { value: "family_elderly", label: "Family", icon: UsersRound },
] as const;

function travelerTypeForProfile(profile: JourneyPlan["travelerProfile"]): JourneyPlan["travelerType"] {
  if (profile === "heavy_luggage") return "luggage";
  if (profile === "family_elderly") return "family";
  return "solo";
}

type JourneyField = "from" | "to" | "train" | "departure" | "arrival";

function fieldErrorId(index: number, field: JourneyField): string {
  return `leg-${index}-${field}-error`;
}

function isValidAlertEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidAlertPhone(value: string): boolean {
  const phone = value.trim();
  if (!phone) return true;
  if (/[^\d+().\-\s]/.test(phone) || (phone.match(/\+/g) ?? []).length > 1) return false;
  if (phone.includes("+") && !phone.startsWith("+")) return false;

  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10 && "6789".includes(digits[0])) return true;
  if (digits.length === 11 && digits.startsWith("0") && "6789".includes(digits[1])) return true;
  if (digits.length === 12 && digits.startsWith("91") && "6789".includes(digits[2])) return true;
  return phone.startsWith("+") && digits.length >= 8 && digits.length <= 15 && digits[0] !== "0";
}

const JOURNEY_DRAFT_STORAGE_KEY = "fog_mode_journey_draft_v1";

function indiaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function stationCodeFor(value: string, stations: AutocompleteData["stations"]): string {
  const station = value.trim();
  const explicitCode = station.match(/\(([A-Za-z0-9]{2,6})\)\s*$/)?.[1];
  if (explicitCode) return explicitCode.toUpperCase();
  if (/^[A-Za-z0-9]{3,6}$/.test(station)) return station.toUpperCase();

  const normalized = normalizeStation(station);
  const match = stations.find((entry) => [entry.code, entry.name, entry.city]
    .some((candidate) => normalizeStation(candidate) === normalized));
  return match?.code.toUpperCase() ?? "";
}

function trainLookupKey(index: number, from: string, to: string, date: string): string {
  return `${index}:${from}:${to}:${date}`;
}

function isUsableScheduleTime(value: string | null | undefined): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function clearLegTrainSchedule(leg: JourneyLeg, from = leg.from, to = leg.to): JourneyLeg {
  return {
    ...leg,
    from,
    to,
    train: "",
    selectedTrainName: "",
    departure: "",
    arrival: "",
    arrivesDayOffset: 0,
    dirtyDeparts: false,
    dirtyArrives: false,
    lastAutofillKey: "",
  };
}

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
    && typeof value.lastAutofillKey === "string"
    && (value.selectedTrainName === undefined || typeof value.selectedTrainName === "string");
}

function isJourneyDraft(value: unknown): value is StoredJourneyDraft {
  return isRecord(value)
    && Array.isArray(value.legs)
    && value.legs.length > 0
    && value.legs.every(isJourneyLeg)
    && (value.travelerProfile === "solo" || value.travelerProfile === "heavy_luggage" || value.travelerProfile === "family_elderly")
    && (value.travelerType === undefined || value.travelerType === "solo" || value.travelerType === "luggage" || value.travelerType === "family")
    && (value.nsgTier === "NSG-1" || value.nsgTier === "NSG-2" || value.nsgTier === "NSG-3" || value.nsgTier === "NSG-4+")
    && (value.alertEmail === undefined || typeof value.alertEmail === "string")
    && (value.alertPhone === undefined || typeof value.alertPhone === "string")
    && (value.journeyDate === undefined || typeof value.journeyDate === "string");
}

export function saveJourneyDraft(draft: JourneyPlan): void {
  if (typeof window === "undefined") return;

  try {
    const isBlank = draft.legs.length === 1
      && Object.values(draft.legs[0]).every((value) => value === undefined || value === "" || value === false || value === 0)
      && (!draft.journeyDate || draft.journeyDate === indiaToday())
      && draft.travelerProfile === "solo"
      && draft.travelerType === "solo"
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
    if (!isJourneyDraft(parsedDraft)) return null;
    return {
      ...parsedDraft,
      journeyDate: parsedDraft.journeyDate ?? indiaToday(),
      travelerType: parsedDraft.travelerType ?? travelerTypeForProfile(parsedDraft.travelerProfile),
    };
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
  const [journeyDate, setJourneyDate] = useState("");
  const [travelerProfile, setTravelerProfile] = useState<JourneyPlan["travelerProfile"]>("solo");
  const [nsgTier, setNsgTier] = useState<JourneyPlan["nsgTier"]>("NSG-1");
  const [alertEmail, setAlertEmail] = useState("");
  const [alertPhone, setAlertPhone] = useState("");
  const [isDraftLoaded, setIsDraftLoaded] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isAlertDeliveryOpen, setIsAlertDeliveryOpen] = useState(false);
  const [autocompleteData, setAutocompleteData] = useState<AutocompleteData>(FALLBACK_AUTOCOMPLETE_DATA);
  const [liveTrainLookups, setLiveTrainLookups] = useState<Record<string, TrainLookupState>>({});
  const routeIssues = getJourneyRouteIssues(legs, autocompleteData.stations);
  const routeErrors = new Map(routeIssues.map((issue) => [fieldErrorId(issue.legIndex, issue.field), issue.message]));
  const routeLookupSignature = JSON.stringify(legs.map(({ from, to }) => ({ from, to })));
  const canAddLeg = Boolean(legs.at(-1)?.to.trim());

  useEffect(() => {
    let isMounted = true;
    void loadAutocompleteData().then((data) => {
      if (isMounted) setAutocompleteData(data);
    });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const draft = loadJourneyDraft();
    if (draft) {
      // Hydrate only after mount to keep the server and initial client render consistent.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLegs(draft.legs);
      setJourneyDate(draft.journeyDate);
      setTravelerProfile(draft.travelerProfile);
      setNsgTier(draft.nsgTier);
      setAlertEmail(draft.alertEmail ?? "");
      setAlertPhone(draft.alertPhone ?? "");
    } else {
      setJourneyDate(indiaToday());
    }
    setIsDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (!isDraftLoaded) return;
    saveJourneyDraft({
      legs,
      journeyDate,
      travelerProfile,
      travelerType: travelerTypeForProfile(travelerProfile),
      nsgTier,
      alertEmail,
      alertPhone,
    });
  }, [legs, journeyDate, travelerProfile, nsgTier, alertEmail, alertPhone, isDraftLoaded]);

  useEffect(() => {
    if (!isDraftLoaded || !journeyDate) return;
    const controller = new AbortController();
    const routeLegs = JSON.parse(routeLookupSignature) as Array<{ from: string; to: string }>;
    const requests = routeLegs.flatMap((leg, index) => {
      const from = stationCodeFor(leg.from, autocompleteData.stations);
      const to = stationCodeFor(leg.to, autocompleteData.stations);
      if (!from || !to) return [];
      return [{ index, from, to, key: trainLookupKey(index, from, to, journeyDate) }];
    });

    const timeoutId = window.setTimeout(() => {
      if (requests.length === 0) {
        setLiveTrainLookups({});
        return;
      }

      setLiveTrainLookups(Object.fromEntries(requests.map(({ key }) => [key, { trains: [], loading: true }])));
      const requestPromises = new Map<string, Promise<TrainsBetweenResponse>>();
      for (const request of requests) {
        const routeKey = `${request.from}:${request.to}:${journeyDate}`;
        let pending = requestPromises.get(routeKey);
        if (!pending) {
          pending = getTrainsBetween(request.from, request.to, journeyDate, controller.signal);
          requestPromises.set(routeKey, pending);
        }
        void pending.then((result) => {
          if (controller.signal.aborted) return;
          setLiveTrainLookups((current) => ({
            ...current,
            [request.key]: {
              trains: result.trains,
              loading: false,
              message: result.message,
              source: result.source,
            },
          }));
        }).catch((lookupError: unknown) => {
          if (controller.signal.aborted) return;
          setLiveTrainLookups((current) => ({
            ...current,
            [request.key]: {
              trains: [],
              loading: false,
              message: lookupError instanceof Error
                ? lookupError.message
                : "Live train search is unavailable.",
              source: "stored_fallback",
            },
          }));
        });
      }
    }, requests.length === 0 ? 0 : 250);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [autocompleteData.stations, isDraftLoaded, journeyDate, routeLookupSignature]);

  function applySchedules(nextLegs: JourneyLeg[]): JourneyLeg[] {
    return nextLegs.map((leg) => {
      if (leg.selectedTrainName) return leg;
      const resolution = resolveTrainSchedule(leg);
      return applyScheduleAutofill(leg, resolution.schedule);
    });
  }

  function updateLeg(index: number, field: "from" | "to" | "train" | "departure" | "arrival", value: string) {
    const routeChanged = (field === "from" || field === "to") && legs[index]?.[field] !== value;
    if (routeChanged) setLiveTrainLookups({});
    setFieldErrors((current) => {
      const updated = { ...current };
      delete updated[fieldErrorId(index, field)];
      if (field === "to" && routeChanged) {
        for (let legIndex = index + 1; legIndex < legs.length; legIndex += 1) {
          const nextFrom = legIndex === index + 1 ? value : legs[legIndex - 1].to;
          if (legs[legIndex].from !== nextFrom) delete updated[fieldErrorId(legIndex, "from")];
        }
      }
      return updated;
    });
    setLegs((current) => {
      const updated = current.map((leg, legIndex) =>
        legIndex === index
          ? routeChanged
            ? clearLegTrainSchedule(
                leg,
                field === "from" ? value : leg.from,
                field === "to" ? value : leg.to,
              )
            : {
                ...leg,
                [field]: value,
                ...(field === "train" && leg.train !== value
                  ? {
                      selectedTrainName: undefined,
                      departure: "",
                      arrival: "",
                      arrivesDayOffset: 0 as const,
                      dirtyDeparts: false,
                      dirtyArrives: false,
                      lastAutofillKey: "",
                    }
                  : {}),
                ...(field === "departure"
                  ? { dirtyDeparts: true, arrivesDayOffset: inferArrivesDayOffset(value, leg.arrival) }
                  : {}),
                ...(field === "arrival"
                  ? { dirtyArrives: true, arrivesDayOffset: inferArrivesDayOffset(leg.departure, value) }
                  : {}),
              }
          : leg,
      );
      if (field === "to" && routeChanged) {
        for (let legIndex = index + 1; legIndex < updated.length; legIndex += 1) {
          const nextFrom = updated[legIndex - 1].to;
          if (updated[legIndex].from !== nextFrom) {
            updated[legIndex] = clearLegTrainSchedule(updated[legIndex], nextFrom);
          }
        }
      }
      return routeChanged ? updated : applySchedules(updated);
    });
  }

  function chooseSchedule(index: number, schedule: TrainSchedule) {
    setFieldErrors({});
    setLegs((current) => {
      if (index > 0 && normalizeStation(current[index].from) !== normalizeStation(schedule.from)) return current;
      const updated = current.map((leg, legIndex) => legIndex === index
        ? {
            ...leg,
            train: schedule.trainNumber,
            selectedTrainName: undefined,
            from: index === 0 ? schedule.from : leg.from,
            to: schedule.to,
          }
        : leg);
      for (let legIndex = 1; legIndex < updated.length; legIndex += 1) {
        updated[legIndex] = {
          ...updated[legIndex],
          from: updated[legIndex - 1].to,
          selectedTrainName: undefined,
        };
      }
      return applySchedules(updated);
    });
  }

  function chooseLiveTrain(index: number, train: RailRadarTrain) {
    setFieldErrors((current) => {
      const updated = { ...current };
      delete updated[fieldErrorId(index, "train")];
      return updated;
    });
    setLegs((current) => current.map((leg, legIndex) => {
      if (legIndex !== index) return leg;
      const departureTime = isUsableScheduleTime(train.departure_time) ? train.departure_time : "";
      const arrivalTime = isUsableScheduleTime(train.arrival_time) ? train.arrival_time : "";
      const hasCompleteSchedule = Boolean(departureTime && arrivalTime);
      const departure = hasCompleteSchedule ? departureTime : "";
      const arrival = hasCompleteSchedule ? arrivalTime : "";
      return {
        ...leg,
        train: train.train_number,
        selectedTrainName: train.train_name ?? "",
        departure,
        arrival,
        dirtyDeparts: false,
        dirtyArrives: false,
        arrivesDayOffset: inferArrivesDayOffset(departure, arrival),
        lastAutofillKey: JSON.stringify(["railradar", journeyDate, train.train_number]),
      };
    }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: Record<string, string> = {};
    if (!journeyDate) errors["journey-date-error"] = "Choose a travel date.";
    legs.forEach((leg, index) => {
      if (!leg.from.trim()) errors[fieldErrorId(index, "from")] = index === 0 ? "Enter your starting station." : "Enter this leg’s starting station.";
      if (!leg.to.trim()) errors[fieldErrorId(index, "to")] = "Enter a destination station.";
      if (!leg.train.trim()) errors[fieldErrorId(index, "train")] = "Enter a train name or number.";
      if (!leg.departure) errors[fieldErrorId(index, "departure")] = "Add the departure time.";
      else if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(leg.departure)) errors[fieldErrorId(index, "departure")] = "Enter a valid departure time.";
      if (!leg.arrival) errors[fieldErrorId(index, "arrival")] = "Add the arrival time.";
      else if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(leg.arrival)) errors[fieldErrorId(index, "arrival")] = "Enter a valid arrival time.";
    });
    if (alertEmail.trim() && !isValidAlertEmail(alertEmail)) errors["alert-email-error"] = "Enter a valid email address.";
    if (alertPhone.trim() && !isValidAlertPhone(alertPhone)) errors["alert-phone-error"] = "Enter a valid phone number, including its country code if needed.";
    setFieldErrors(errors);
    if (errors["alert-email-error"] || errors["alert-phone-error"]) setIsAlertDeliveryOpen(true);
    if (Object.keys(errors).length > 0 || routeIssues.length > 0) return;

    const normalizedEmail = alertEmail.trim().toLowerCase();
    const trimmedPhone = alertPhone.trim();
    const travelerType = travelerTypeForProfile(travelerProfile);
    saveJourneyDraft({ legs, journeyDate, travelerProfile, travelerType, nsgTier, alertEmail, alertPhone });
    onStart({
      legs,
      journeyDate,
      travelerProfile,
      travelerType,
      nsgTier,
      ...(normalizedEmail ? { alertEmail: normalizedEmail } : {}),
      ...(trimmedPhone ? { alertPhone: trimmedPhone } : {}),
    });
  }

  function handleTrySampleRoute() {
    const sampleLegs: JourneyLeg[] = [
      { ...emptyLeg(), from: "Howrah Junction (HWH)", to: "New Delhi (NDLS)", train: "12301" },
      { ...emptyLeg(), from: "New Delhi (NDLS)", to: "Rajendra Nagar Terminal (RJPB)", train: "12310" },
    ];
    setLegs(applySchedules(sampleLegs));
    setFieldErrors({});
  }

  function handleClearForm() {
    setLegs([emptyLeg()]);
    setJourneyDate(indiaToday());
    setTravelerProfile("solo");
    setNsgTier("NSG-1");
    setAlertEmail("");
    setAlertPhone("");
    setFieldErrors({});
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

      <form noValidate onSubmit={handleSubmit} className="surface-card min-w-0 p-4 sm:p-7">
        <div className="mb-5 flex flex-col gap-3 border-b border-[var(--hairline)] pb-5 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">Your route</p>
            <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">We Build Your Train Journey</h2>
          </div>
          <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            <button
              type="button"
              onClick={handleTrySampleRoute}
              disabled={isStarting}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--hairline)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
            >
              <Sparkles size={14} aria-hidden="true" /> Try sample fog route
            </button>
            <button
              type="button"
              onClick={handleClearForm}
              disabled={isStarting}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--subtle)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw size={14} aria-hidden="true" /> Clear form
            </button>
          </div>
        </div>

        <label className="mb-5 block max-w-xs">
          <span className="field-label">Travel date</span>
          <input
            required
            type="date"
            id="journey-date"
            value={journeyDate}
            aria-invalid={Boolean(fieldErrors["journey-date-error"])}
            aria-describedby={fieldErrors["journey-date-error"] ? "journey-date-error" : undefined}
            onChange={(event) => {
              const nextDate = event.target.value;
              setJourneyDate(nextDate);
              setLegs((current) => current.map((leg) => leg.selectedTrainName
                ? {
                    ...leg,
                    selectedTrainName: undefined,
                    departure: leg.dirtyDeparts ? leg.departure : "",
                    arrival: leg.dirtyArrives ? leg.arrival : "",
                    arrivesDayOffset: leg.dirtyArrives
                      ? inferArrivesDayOffset(leg.dirtyDeparts ? leg.departure : "", leg.arrival)
                      : 0,
                    lastAutofillKey: "",
                  }
                : leg));
              setFieldErrors((current) => ({ ...current, "journey-date-error": "" }));
            }}
            className="field-input min-h-11 tabular-nums"
          />
          {fieldErrors["journey-date-error"] ? <span id="journey-date-error" role="alert" className="mt-1 block text-[11px] text-[var(--red)]">{fieldErrors["journey-date-error"]}</span> : null}
        </label>

        <div className="space-y-4">
          {legs.map((leg, index) => {
            const resolution = resolveTrainSchedule(leg);
            const excludedTrainIdentities = legs
              .filter((_, legIndex) => legIndex !== index)
              .map((otherLeg) => normalizeTrainIdentity(otherLeg.train))
              .filter(Boolean);
            const excludedTrainSet = new Set(excludedTrainIdentities);
            const fromCode = stationCodeFor(leg.from, autocompleteData.stations);
            const toCode = stationCodeFor(leg.to, autocompleteData.stations);
            const lookup = fromCode && toCode
              ? liveTrainLookups[trainLookupKey(index, fromCode, toCode, journeyDate)]
              : undefined;
            const candidateSchedules = resolution.candidates.filter((schedule) =>
              (index === 0 || normalizeStation(leg.from) === normalizeStation(schedule.from))
              && !excludedTrainSet.has(normalizeTrainIdentity(schedule.trainNumber)),
            );
            return (
              <div key={index} className="min-w-0">
                <fieldset className="leg-enter min-w-0 rounded-[1.15rem] border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5">
                  <legend className="px-2 text-xs font-semibold tracking-wide text-[var(--text-secondary)]">Leg {index + 1}</legend>
                  <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                    <StationAutocomplete
                      id={`leg-${index + 1}-from`}
                      label="From"
                      value={leg.from}
                      onChange={(value) => updateLeg(index, "from", value)}
                      stations={autocompleteData.stations}
                      placeholder="Station name or code"
                      error={fieldErrors[fieldErrorId(index, "from")] ?? routeErrors.get(fieldErrorId(index, "from"))}
                    />
                    <StationAutocomplete
                      id={`leg-${index + 1}-to`}
                      label={index === 0 ? "Destination / junction" : "Destination"}
                      value={leg.to}
                      onChange={(value) => updateLeg(index, "to", value)}
                      stations={autocompleteData.stations}
                      placeholder="Station name or code"
                      error={fieldErrors[fieldErrorId(index, "to")] ?? routeErrors.get(fieldErrorId(index, "to"))}
                    />
                    <TrainAutocomplete
                      id={`leg-${index + 1}-train`}
                      label="Train name / number"
                      value={leg.selectedTrainName ? `${leg.train} · ${leg.selectedTrainName}` : leg.train}
                      onChange={(value) => updateLeg(index, "train", value)}
                      trains={autocompleteData.trains}
                      origin={leg.from}
                      destination={leg.to}
                      liveTrains={lookup?.trains}
                      lookupLoading={lookup?.loading}
                      lookupDate={journeyDate}
                      lookupMessage={lookup?.message}
                      onLiveTrainSelect={(train) => chooseLiveTrain(index, train)}
                      excludedTrainIdentities={excludedTrainIdentities}
                      error={fieldErrors[fieldErrorId(index, "train")] ?? routeErrors.get(fieldErrorId(index, "train"))}
                    />
                    {!leg.selectedTrainName && resolution.candidates.length > 1 && candidateSchedules.length > 0 ? (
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
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="min-w-0">
                        <span className="field-label">Departs</span>
                        <input
                          required
                          type="time"
                          id={`leg-${index}-departure`}
                          aria-label={`Leg ${index + 1} departure time`}
                          aria-required="true"
                          aria-invalid={Boolean(fieldErrors[fieldErrorId(index, "departure")])}
                          aria-describedby={fieldErrors[fieldErrorId(index, "departure")] ? fieldErrorId(index, "departure") : undefined}
                          value={leg.departure}
                          onChange={(event) => updateLeg(index, "departure", event.target.value)}
                          className="field-input tabular-nums"
                        />
                        {fieldErrors[fieldErrorId(index, "departure")] ? <span id={fieldErrorId(index, "departure")} role="alert" className="mt-1 block text-[11px] text-[var(--red)]">{fieldErrors[fieldErrorId(index, "departure")]}</span> : null}
                      </label>
                      <label className="min-w-0">
                        <span className="field-label">Arrives</span>
                        <input
                          required
                          type="time"
                          id={`leg-${index}-arrival`}
                          aria-label={`Leg ${index + 1} arrival time`}
                          aria-required="true"
                          aria-invalid={Boolean(fieldErrors[fieldErrorId(index, "arrival")])}
                          aria-describedby={fieldErrors[fieldErrorId(index, "arrival")] ? fieldErrorId(index, "arrival") : undefined}
                          value={leg.arrival}
                          onChange={(event) => updateLeg(index, "arrival", event.target.value)}
                          className="field-input tabular-nums"
                        />
                        {fieldErrors[fieldErrorId(index, "arrival")] ? <span id={fieldErrorId(index, "arrival")} role="alert" className="mt-1 block text-[11px] text-[var(--red)]">{fieldErrors[fieldErrorId(index, "arrival")]}</span> : null}
                      </label>
                    </div>
                    {leg.selectedTrainName ? (
                      <p className="sm:col-span-2 text-[10px] text-[var(--text-muted)]">
                        RailRadar schedule for {journeyDate} · editable{leg.arrivesDayOffset ? " · arrives next day" : ""}
                      </p>
                    ) : resolution.schedule ? (
                      <p className="sm:col-span-2 text-[10px] text-[var(--text-muted)]">
                        Auto-filled (editable) · sample timetable{leg.arrivesDayOffset ? " · arrives next day" : ""}
                      </p>
                    ) : null}
                  </div>
                  {index > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLegs((current) => current.slice(0, -1));
                        setFieldErrors({});
                      }}
                      className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--text-muted)] transition hover:bg-[var(--subtle)] hover:text-[var(--red)]"
                      aria-label={`Remove leg ${index + 1}`}
                    >
                      <X size={14} aria-hidden="true" /> Remove last leg
                    </button>
                  ) : null}
                </fieldset>
                {index < legs.length - 1 ? (
                  <div aria-hidden="true" className="flex min-h-11 items-center gap-3 px-5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                    <span className="h-5 border-l border-dashed border-[var(--text-muted)]" />
                    <span className="rounded-full border border-dashed border-[var(--hairline)] bg-[var(--subtle)] px-3 py-1.5">Change trains · {leg.to || "connection station"}</span>
                  </div>
                ) : null}
              </div>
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

        <details
          className="group mt-5 overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--surface)]"
          open={isAlertDeliveryOpen}
          onToggle={(event) => setIsAlertDeliveryOpen(event.currentTarget.open)}
        >
          <summary className="drawer-summary min-h-12 cursor-pointer px-4 py-3 text-xs">
            <span>Alert delivery (optional)</span>
            <span className="flex items-center gap-2 text-[11px] font-normal text-[var(--text-muted)]">
              Email or mobile alerts <ChevronDown size={15} className="transition group-open:rotate-180" aria-hidden="true" />
            </span>
          </summary>
          <div className="border-t border-[var(--hairline)] bg-[var(--subtle)]/60 p-4 sm:p-5">
            <p className="text-[11px] leading-5 text-[var(--text-secondary)]">
              Optional: 1-tap SNS email confirmation for AMBER/RED changes. India +91 SMS stays deferred pending TRAI DLT setup; you can also share the /trip/&lt;id&gt; link.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="min-w-0">
                <span className="field-label">Alert email</span>
                <input
                  id="alert-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={alertEmail}
                  aria-invalid={Boolean(fieldErrors["alert-email-error"])}
                  aria-describedby={fieldErrors["alert-email-error"] ? "alert-email-error" : undefined}
                  onChange={(event) => {
                    setAlertEmail(event.target.value);
                    setFieldErrors((current) => ({ ...current, "alert-email-error": "" }));
                  }}
                  className="field-input min-h-11"
                />
                {fieldErrors["alert-email-error"] ? <span id="alert-email-error" role="alert" className="mt-1 block text-[11px] text-[var(--red)]">{fieldErrors["alert-email-error"]}</span> : null}
              </label>
              <label className="min-w-0">
                <span className="field-label">Mobile number (SMS)</span>
                <input
                  id="alert-phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+9198XXXXXXXX"
                  value={alertPhone}
                  aria-invalid={Boolean(fieldErrors["alert-phone-error"])}
                  aria-describedby={fieldErrors["alert-phone-error"] ? "alert-phone-error" : undefined}
                  onChange={(event) => {
                    setAlertPhone(event.target.value);
                    setFieldErrors((current) => ({ ...current, "alert-phone-error": "" }));
                  }}
                  className="field-input min-h-11"
                />
                {fieldErrors["alert-phone-error"] ? <span id="alert-phone-error" role="alert" className="mt-1 block text-[11px] text-[var(--red)]">{fieldErrors["alert-phone-error"]}</span> : null}
              </label>
            </div>
          </div>
        </details>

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
          <button type="submit" disabled={isStarting || legs.length < 2} aria-busy={isStarting} className="primary-button min-h-11 w-full sm:w-auto">
            {isStarting ? <LoaderCircle className="animate-spin" size={17} aria-hidden="true" /> : null}
            {isStarting ? "Starting monitor..." : "Start Monitoring"}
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