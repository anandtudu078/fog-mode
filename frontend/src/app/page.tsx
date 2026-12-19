"use client";

import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Check,
  ChevronDown,
  Clock3,
  CircleHelp,
  CloudFog,
  LoaderCircle,
  MapPin,
  Plus,
  ShieldCheck,
  TrainFront,
  Trash2,
} from "lucide-react";
import { FormEvent, useState } from "react";
import {
  createTrip,
  FeedbackInput,
  getTripStatus,
  simulateTripDelay,
  submitFeedback,
  stopTrip,
  Trip,
  TripEvaluation,
} from "@/lib/api";

const STATIONS = [
  "New Delhi (NDLS)",
  "Kanpur Central (CNB)",
  "Prayagraj Junction (PRYJ)",
  "Varanasi Junction (BSB)",
  "Howrah Junction (HWH)",
  "Patna Junction (PNBE)",
  "Lucknow Charbagh (LKO)",
  "Jaipur Junction (JP)",
];

const SAMPLE_TRAINS = [
  { number: "12301", name: "Howrah Rajdhani" },
  { number: "12952", name: "Mumbai Rajdhani" },
  { number: "12002", name: "Shatabdi Express" },
  { number: "12560", name: "Shiv Ganga Express" },
  { number: "12310", name: "Rajendra Nagar Express" },
];

interface JourneyTransfer {
  trip: Trip;
  evaluation: TripEvaluation;
  dataSource?: string;
  liveError?: string;
  simulatorError?: string;
  stopError?: string;
}

function statusStyle(status: string) {
  if (status === "RED") {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }
  if (status === "AMBER") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (status === "STOPPED") {
    return "border-[#dfe5e1] bg-[#f3f5f3] text-[#718078]";
  }
  return "border-emerald-200 bg-emerald-50 text-emerald-700";
}

function isTripActive(trip: Trip) {
  return trip.active !== false && trip.status !== "STOPPED";
}

function readableError(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function OutcomeFeedbackDrawer({
  trip,
  walkTimeMin,
}: {
  trip: Trip;
  walkTimeMin: number;
}) {
  const [actualDelayMin, setActualDelayMin] = useState(
    Math.max(0, trip.leg1_delay_min),
  );
  const [recoveredMin, setRecoveredMin] = useState(0);
  const [actualWalkTimeMin, setActualWalkTimeMin] = useState(
    Math.max(0, walkTimeMin),
  );
  const [crowdLevel, setCrowdLevel] = useState<FeedbackInput["crowd_level"] | "">("");
  const [dayType, setDayType] = useState<FeedbackInput["day_type"] | "">("");
  const [madeConnection, setMadeConnection] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!crowdLevel || !dayType || !madeConnection) {
      return;
    }
    setIsSubmitting(true);
    setMessage("");
    setErrorMessage("");
    try {
      await submitFeedback({
        trip_id: trip.trip_id,
        actual_delay_min: actualDelayMin,
        recovered_min: recoveredMin,
        walk_time_min: actualWalkTimeMin,
        crowd_level: crowdLevel,
        day_type: dayType,
        made_connection: madeConnection === "true",
      });
      setMessage("Journey outcome saved. Thanks for helping improve future estimates.");
    } catch (error) {
      setErrorMessage(readableError(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <details className="group mt-5 border-t border-[#edf0ed] pt-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-[#74847b]">
        <span>Train with journey outcome</span>
        <ChevronDown className="transition group-open:rotate-180" size={16} />
      </summary>
      <form
        onSubmit={handleSubmit}
        className="mt-4 grid gap-3 rounded-2xl bg-[#f8faf8] p-4 sm:grid-cols-2"
      >
        <label className="text-[11px] font-medium text-[#76867d]">
          Actual train delay (min)
          <input
            type="number"
            min="0"
            step="1"
            required
            value={actualDelayMin}
            onChange={(event) => setActualDelayMin(Number(event.target.value))}
            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
          />
        </label>
        <label className="text-[11px] font-medium text-[#76867d]">
          Delay recovered (min)
          <input
            type="number"
            min="0"
            step="1"
            required
            value={recoveredMin}
            onChange={(event) => setRecoveredMin(Number(event.target.value))}
            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
          />
        </label>
        <label className="text-[11px] font-medium text-[#76867d]">
          Actual station walk (min)
          <input
            type="number"
            min="0"
            step="1"
            required
            value={actualWalkTimeMin}
            onChange={(event) => setActualWalkTimeMin(Number(event.target.value))}
            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
          />
        </label>
        <label className="text-[11px] font-medium text-[#76867d]">
          Station crowd
          <select
            required
            value={crowdLevel}
            onChange={(event) => {
              const value = event.target.value;
              setCrowdLevel(
                value === "Quiet" || value === "Busy" || value === "Packed"
                  ? value
                  : "",
              );
            }}
            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
          >
            <option value="">Choose observed crowd</option>
            <option value="Quiet">Quiet</option>
            <option value="Busy">Busy</option>
            <option value="Packed">Packed</option>
          </select>
        </label>
        <label className="text-[11px] font-medium text-[#76867d]">
          Day type
          <select
            required
            value={dayType}
            onChange={(event) => {
              const value = event.target.value;
              setDayType(
                value === "weekday" || value === "weekend" || value === "holiday"
                  ? value
                  : "",
              );
            }}
            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
          >
            <option value="">Choose day type</option>
            <option value="weekday">Weekday</option>
            <option value="weekend">Weekend</option>
            <option value="holiday">Holiday</option>
          </select>
        </label>
        <label className="text-[11px] font-medium text-[#76867d]">
          Made the connection?
          <select
            required
            value={madeConnection}
            onChange={(event) => setMadeConnection(event.target.value)}
            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
          >
            <option value="">Choose outcome</option>
            <option value="true">Yes</option>
            <option value="false">No</option>
          </select>
        </label>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#e6efe9] px-3.5 py-2.5 text-xs font-semibold text-[#456851] transition hover:bg-[#dbe9df] disabled:cursor-wait disabled:opacity-60"
          >
            {isSubmitting ? <LoaderCircle className="animate-spin" size={14} /> : null}
            Submit outcome
          </button>
          {message ? <p role="status" className="mt-2 text-xs text-[#456851]">{message}</p> : null}
          {errorMessage ? <p role="alert" className="mt-2 text-xs text-rose-700">{errorMessage}</p> : null}
        </div>
      </form>
    </details>
  );
}

export default function Home() {
  const [activeScreen, setActiveScreen] = useState<"plan" | "active">("plan");
  const [origin, setOrigin] = useState("New Delhi (NDLS)");
  const [destination, setDestination] = useState("Howrah Junction (HWH)");
  const [connections, setConnections] = useState(["Kanpur Central (CNB)"]);
  const [trainNumbers, setTrainNumbers] = useState(["12301", "12952"]);
  const [arrivalTime, setArrivalTime] = useState("10:00");
  const [departureTime, setDepartureTime] = useState("11:15");
  const [fogDensity, setFogDensity] = useState("dense");
  const [travelerProfile, setTravelerProfile] = useState("solo");
  const [nsgTier, setNsgTier] = useState("NSG-1");
  const [transfers, setTransfers] = useState<JourneyTransfer[]>([]);
  const [isStarting, setIsStarting] = useState(false);
  const [liveTripId, setLiveTripId] = useState<string>();
  const [stoppingTripId, setStoppingTripId] = useState<string>();
  const [simulatorTripId, setSimulatorTripId] = useState<string>();
  const [simulatedDelay, setSimulatedDelay] = useState(45);
  const [simulatedPingAge, setSimulatedPingAge] = useState(5);
  const [pageError, setPageError] = useState("");
  const activeTransferCount = transfers.filter(({ trip }) => isTripActive(trip)).length;

  function updateConnections(nextConnections: string[]) {
    setConnections(nextConnections);
    setTrainNumbers((current) =>
      Array.from({ length: nextConnections.length + 1 }, (_, index) =>
        current[index] ?? SAMPLE_TRAINS[index % SAMPLE_TRAINS.length].number,
      ),
    );
  }

  async function startMonitoring(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPageError("");
    const stops = [origin, ...connections, destination];
    if (stops.some((stop) => !stop.trim())) {
      setPageError("Add a station for every stop before starting monitoring.");
      return;
    }

    setIsStarting(true);
    const createdTransfers: JourneyTransfer[] = [];
    try {
      for (let index = 0; index < connections.length; index += 1) {
        const created = await createTrip({
          junction: connections[index].trim(),
          nsg_tier: nsgTier,
          leg1_train: trainNumbers[index],
          leg2_train: trainNumbers[index + 1],
          leg1_arr: arrivalTime,
          leg2_dep: departureTime,
          fog_density: fogDensity,
          traveler_profile: travelerProfile,
        });
        createdTransfers.push({
          trip: created.trip,
          evaluation: created.evaluation,
        });
      }
      setTransfers(createdTransfers);
      setActiveScreen("active");
    } catch (error) {
      setTransfers(createdTransfers);
      if (createdTransfers.length > 0) {
        setActiveScreen("active");
        setPageError(
          `Monitoring started for ${createdTransfers.length} connection(s), but another could not be created: ${readableError(error)}`,
        );
      } else {
        setPageError(readableError(error));
      }
    } finally {
      setIsStarting(false);
    }
  }

  async function checkLiveStatus(tripId: string) {
    setLiveTripId(tripId);
    setTransfers((current) =>
      current.map((item) =>
        item.trip.trip_id === tripId ? { ...item, liveError: undefined } : item,
      ),
    );
    try {
      const result = await getTripStatus(tripId, true);
      setTransfers((current) =>
        current.map((item) =>
          item.trip.trip_id === tripId
            ? {
                ...item,
                trip: result.trip,
                evaluation: result.evaluation,
                dataSource: result.data_source,
              }
            : item,
        ),
      );
    } catch (error) {
      setTransfers((current) =>
        current.map((item) =>
          item.trip.trip_id === tripId
            ? { ...item, liveError: readableError(error) }
            : item,
        ),
      );
    } finally {
      setLiveTripId(undefined);
    }
  }

  async function runSimulator(tripId: string, fog: string) {
    setSimulatorTripId(tripId);
    setTransfers((current) =>
      current.map((item) =>
        item.trip.trip_id === tripId
          ? { ...item, simulatorError: undefined }
          : item,
      ),
    );
    try {
      const result = await simulateTripDelay({
        trip_id: tripId,
        leg1_delay_min: simulatedDelay,
        last_ping_age_min: simulatedPingAge,
        fog_density: fog,
      });
      setTransfers((current) =>
        current.map((item) =>
          item.trip.trip_id === tripId
            ? {
                ...item,
                trip: {
                  ...item.trip,
                  leg1_delay_min: simulatedDelay,
                  last_ping_age_min: simulatedPingAge,
                  fog_density: fog,
                  status: result.new_status,
                  margin_min: result.evaluation.margin_min,
                },
                evaluation: result.evaluation,
              }
            : item,
        ),
      );
    } catch (error) {
      setTransfers((current) =>
        current.map((item) =>
          item.trip.trip_id === tripId
            ? { ...item, simulatorError: readableError(error) }
            : item,
        ),
      );
    } finally {
      setSimulatorTripId(undefined);
    }
  }

  async function stopMonitoring(tripId: string) {
    setStoppingTripId(tripId);
    setTransfers((current) =>
      current.map((item) =>
        item.trip.trip_id === tripId ? { ...item, stopError: undefined } : item,
      ),
    );
    try {
      const result = await stopTrip(tripId);
      setTransfers((current) =>
        current.map((item) =>
          item.trip.trip_id === result.trip_id
            ? {
                ...item,
                trip: { ...item.trip, active: result.active, status: result.status },
                evaluation: { ...item.evaluation, status: result.status },
              }
            : item,
        ),
      );
    } catch (error) {
      setTransfers((current) =>
        current.map((item) =>
          item.trip.trip_id === tripId
            ? { ...item, stopError: readableError(error) }
            : item,
        ),
      );
    } finally {
      setStoppingTripId(undefined);
    }
  }

  function planAnotherJourney() {
    setActiveScreen("plan");
    setTransfers([]);
    setPageError("");
  }

  return (
    <main className="min-h-screen bg-[#f7f8f6] text-[#21332d]">
      <datalist id="station-catalog">
        {STATIONS.map((station) => (
          <option value={station} key={station} />
        ))}
      </datalist>

      <header className="border-b border-[#e6ebe7] bg-white/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <a href="#" className="flex items-center gap-2.5" aria-label="Fog Mode home">
            <span className="flex size-9 items-center justify-center rounded-xl bg-[#e6f0eb] text-[#315d4a]">
              <CloudFog size={21} strokeWidth={1.8} />
            </span>
            <span className="text-[17px] font-semibold tracking-tight">fog mode</span>
          </a>
          <div className="hidden items-center gap-2 text-xs font-medium text-[#74847d] sm:flex">
            <span className={activeScreen === "plan" ? "text-[#315d4a]" : ""}>01 Plan</span>
            <span className="h-px w-8 bg-[#dfe6e1]" />
            <span className={activeScreen === "active" ? "text-[#315d4a]" : ""}>02 Monitor</span>
          </div>
          <span className="flex items-center gap-1.5 rounded-full bg-[#f1f5f2] px-3 py-1.5 text-xs font-medium text-[#597067]">
            <ShieldCheck size={14} />
            Calm connections
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        {activeScreen === "plan" ? (
          <section className="mx-auto max-w-3xl">
            <div className="mb-8 max-w-2xl">
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[#6b8779]">
                Winter travel, with a little more certainty
              </p>
              <h1 className="text-3xl font-semibold tracking-tight text-[#23372f] sm:text-[40px]">
                Plan your journey
              </h1>
              <p className="mt-3 max-w-xl text-[15px] leading-7 text-[#73817b]">
                Keep an eye on every transfer. We&apos;ll help you see when fog or a
                delay could make a connection tight.
              </p>
            </div>

            <form
              onSubmit={startMonitoring}
              className="rounded-3xl border border-[#e4eae5] bg-white p-5 shadow-[0_12px_42px_rgba(47,73,58,0.055)] sm:p-8"
            >
              <div className="mb-6 flex items-center justify-between border-b border-[#edf0ed] pb-5">
                <div>
                  <h2 className="font-semibold text-[#2b4036]">Your route</h2>
                  <p className="mt-1 text-sm text-[#84918b]">Add each station where you change trains.</p>
                </div>
                <TrainFront className="text-[#829a8d]" size={22} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-[#52655c]">
                  Starting station
                  <span className="relative mt-2 block">
                    <MapPin className="absolute left-3 top-3.5 text-[#8ca095]" size={17} />
                    <input
                      required
                      list="station-catalog"
                      value={origin}
                      onChange={(event) => setOrigin(event.target.value)}
                      placeholder="Search station or code"
                      className="w-full rounded-xl border border-[#dfe7e1] bg-[#fbfcfb] py-3 pl-10 pr-3 text-sm text-[#2d4137] outline-none transition focus:border-[#739782] focus:ring-4 focus:ring-[#eaf2ed]"
                    />
                  </span>
                </label>
                <label className="block text-sm font-medium text-[#52655c]">
                  Final destination
                  <span className="relative mt-2 block">
                    <MapPin className="absolute left-3 top-3.5 text-[#8ca095]" size={17} />
                    <input
                      required
                      list="station-catalog"
                      value={destination}
                      onChange={(event) => setDestination(event.target.value)}
                      placeholder="Search station or code"
                      className="w-full rounded-xl border border-[#dfe7e1] bg-[#fbfcfb] py-3 pl-10 pr-3 text-sm text-[#2d4137] outline-none transition focus:border-[#739782] focus:ring-4 focus:ring-[#eaf2ed]"
                    />
                  </span>
                </label>
              </div>

              <div className="my-7 rounded-2xl bg-[#f7f9f7] p-4 sm:p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#41564b]">Connecting destinations</h3>
                    <p className="mt-1 text-xs text-[#87938d]">Each stop represents a train transfer to monitor.</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-[#75867d]">
                    {connections.length} transfer{connections.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="space-y-3">
                  {connections.map((connection, index) => (
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)_minmax(0,0.85fr)_auto]" key={index}>
                      <label className="block text-xs font-medium text-[#708078]">
                        Transfer {index + 1}
                        <input
                          required
                          list="station-catalog"
                          value={connection}
                          onChange={(event) => {
                            const next = [...connections];
                            next[index] = event.target.value;
                            setConnections(next);
                          }}
                          placeholder="Search station or code"
                          className="mt-1.5 w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137] outline-none focus:border-[#739782] focus:ring-4 focus:ring-[#eaf2ed]"
                        />
                      </label>
                      <label className="block text-xs font-medium text-[#708078]">
                        Train arriving
                        <select
                          value={trainNumbers[index] ?? SAMPLE_TRAINS[0].number}
                          onChange={(event) => {
                            const next = [...trainNumbers];
                            next[index] = event.target.value;
                            setTrainNumbers(next);
                          }}
                          className="mt-1.5 w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137] outline-none focus:border-[#739782] focus:ring-4 focus:ring-[#eaf2ed]"
                        >
                          {SAMPLE_TRAINS.map((train) => (
                            <option value={train.number} key={train.number}>
                              {train.number} - {train.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs font-medium text-[#708078]">
                        Train after transfer
                        <select
                          value={trainNumbers[index + 1] ?? SAMPLE_TRAINS[1].number}
                          onChange={(event) => {
                            const next = [...trainNumbers];
                            next[index + 1] = event.target.value;
                            setTrainNumbers(next);
                          }}
                          className="mt-1.5 w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137] outline-none focus:border-[#739782] focus:ring-4 focus:ring-[#eaf2ed]"
                        >
                          {SAMPLE_TRAINS.map((train) => (
                            <option value={train.number} key={train.number}>
                              {train.number} - {train.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        disabled={connections.length === 1}
                        onClick={() =>
                          updateConnections(connections.filter((_, itemIndex) => itemIndex !== index))
                        }
                        aria-label={`Remove transfer ${index + 1}`}
                        className="mt-5 flex size-10 items-center justify-center self-end rounded-xl text-[#89978f] transition hover:bg-white hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 sm:mt-0"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => updateConnections([...connections, ""])}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-[#47705a] transition hover:bg-white"
                >
                  <Plus size={16} />
                  Add connecting destination
                </button>
              </div>

              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl border border-[#edf0ed] px-4 py-3 text-sm font-medium text-[#62746b]">
                  Journey details
                  <ChevronDown className="transition group-open:rotate-180" size={17} />
                </summary>
                <div className="grid gap-4 px-1 pb-1 pt-4 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[#708078]">
                    Arrival at each transfer
                    <input
                      type="time"
                      value={arrivalTime}
                      onChange={(event) => setArrivalTime(event.target.value)}
                      className="mt-1.5 block w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137]"
                    />
                  </label>
                  <label className="text-xs font-medium text-[#708078]">
                    Connecting train departs
                    <input
                      type="time"
                      value={departureTime}
                      onChange={(event) => setDepartureTime(event.target.value)}
                      className="mt-1.5 block w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137]"
                    />
                  </label>
                  <label className="text-xs font-medium text-[#708078]">
                    Station category
                    <select
                      value={nsgTier}
                      onChange={(event) => setNsgTier(event.target.value)}
                      className="mt-1.5 block w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137]"
                    >
                      <option value="NSG-1">NSG-1</option>
                      <option value="NSG-2">NSG-2</option>
                      <option value="NSG-3">NSG-3</option>
                      <option value="NSG-4+">NSG-4+</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-[#708078]">
                    Fog conditions
                    <select
                      value={fogDensity}
                      onChange={(event) => setFogDensity(event.target.value)}
                      className="mt-1.5 block w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137]"
                    >
                      <option value="clear">Clear</option>
                      <option value="moderate">Moderate fog</option>
                      <option value="dense">Dense fog</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-[#708078] sm:col-span-2">
                    Traveler profile
                    <select
                      value={travelerProfile}
                      onChange={(event) => setTravelerProfile(event.target.value)}
                      className="mt-1.5 block w-full rounded-xl border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#2d4137]"
                    >
                      <option value="solo">Solo traveler</option>
                      <option value="heavy_luggage">Heavy luggage</option>
                      <option value="family_elderly">Family / elderly traveler</option>
                    </select>
                  </label>
                </div>
              </details>

              <div className="mt-7 flex flex-col gap-3 border-t border-[#edf0ed] pt-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-sm text-xs leading-5 text-[#87938d]">
                  Sample station and train suggestions are for convenience. You can type any station.
                </p>
                <button
                  type="submit"
                  disabled={isStarting}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#315d49] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#264c3a] disabled:cursor-wait disabled:opacity-70"
                >
                  {isStarting ? <LoaderCircle className="animate-spin" size={17} /> : null}
                  Start Monitoring
                  {!isStarting ? <ArrowRight size={16} /> : null}
                </button>
              </div>
              {pageError ? (
                <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  {pageError}
                </p>
              ) : null}
            </form>

            <p className="mt-5 flex items-start gap-2 px-1 text-xs leading-5 text-[#829089]">
              <CircleHelp className="mt-0.5 shrink-0" size={14} />
              Fog Mode is a planning aid. Always confirm live train details with official railway sources.
            </p>
          </section>
        ) : (
          <section className="mx-auto max-w-4xl">
            <button
              type="button"
              onClick={planAnotherJourney}
              className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[#6e8177] transition hover:text-[#315d49]"
            >
              <ArrowLeft size={16} />
              Plan another journey
            </button>
            <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#6b8779]">
                  Your connections
                </p>
                <h1 className="text-3xl font-semibold tracking-tight text-[#23372f] sm:text-[38px]">
                  Active journey
                </h1>
                <p className="mt-2 text-sm text-[#73817b]">
                  {origin} <ArrowRight className="mx-1 inline" size={14} /> {destination}
                </p>
              </div>
              <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[#dce9df] bg-white px-3.5 py-2 text-xs font-medium text-[#587362]">
                <span className={`size-2 rounded-full ${activeTransferCount > 0 ? "animate-pulse bg-[#6d9d7c]" : "bg-[#9aa69f]"}`} />
                {activeTransferCount > 0
                  ? `Monitoring ${activeTransferCount} of ${transfers.length} transfer${transfers.length === 1 ? "" : "s"}`
                  : "Monitoring stopped"}
              </span>
            </div>

            {pageError ? (
              <p role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {pageError}
              </p>
            ) : null}

            <div className="space-y-4">
              {transfers.map(({ trip, evaluation, dataSource, liveError, simulatorError, stopError }, index) => (
                <article
                  key={trip.trip_id}
                  className="overflow-hidden rounded-3xl border border-[#e4eae5] bg-white shadow-[0_12px_42px_rgba(47,73,58,0.045)]"
                >
                  <div className="p-5 sm:p-7">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#829188]">
                          Transfer {index + 1}
                        </p>
                        <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-[#2c4136]">
                          {trip.junction}
                        </h2>
                      </div>
                      <span className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${statusStyle(evaluation.status)}`}>
                        {evaluation.status}
                      </span>
                    </div>

                    <div className="my-6 flex flex-col gap-3 rounded-2xl bg-[#f8faf8] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#688273]">
                          <TrainFront size={18} />
                        </span>
                        <div>
                          <p className="text-[11px] font-medium text-[#84928a]">Arriving train</p>
                          <p className="mt-0.5 text-sm font-semibold text-[#40564a]">{trip.leg1_train}</p>
                        </div>
                      </div>
                      <div className="hidden h-px flex-1 bg-[#dfe7e1] sm:block" />
                      <ArrowRight className="hidden text-[#a2b0a7] sm:block" size={16} />
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 items-center justify-center rounded-xl bg-white text-[#688273]">
                          <TrainFront size={18} />
                        </span>
                        <div>
                          <p className="text-[11px] font-medium text-[#84928a]">Connecting train</p>
                          <p className="mt-0.5 text-sm font-semibold text-[#40564a]">{trip.leg2_train}</p>
                        </div>
                      </div>
                      <div className="sm:ml-4 sm:border-l sm:border-[#e3e9e4] sm:pl-5">
                        <p className="text-[11px] font-medium text-[#84928a]">Connection margin</p>
                        <p className="mt-0.5 text-sm font-semibold text-[#40564a]">
                          {evaluation.margin_min} min
                        </p>
                      </div>
                    </div>

                    <div className="mb-5 rounded-2xl border border-[#edf0ed] bg-[#fbfcfb] px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#829188]">
                        History &amp; Crowd
                      </p>
                      <p className="mt-1 text-xs text-[#64766c]">
                        {evaluation.crowd_forecast ?? "No history yet"}
                        {" · "}
                        {evaluation.hist_samples ?? 0} delay / {evaluation.crowd_samples ?? 0} crowd samples
                        {" · "}
                        {evaluation.confidence ?? "Low"} confidence
                      </p>
                      <p className="mt-1 text-[11px] text-[#89958e]">
                        {evaluation.hist_avg_delay_min != null
                          ? `Learned average delay: ${evaluation.hist_avg_delay_min} min. `
                          : evaluation.external_avg_delay_min != null
                            ? `RailRadar average delay: ${evaluation.external_avg_delay_min} min. `
                          : ""}
                        {evaluation.recovery_outlook ?? "No recovery history yet"}
                      </p>
                    </div>

                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 rounded-lg bg-[#f0f5f1] p-1.5 text-[#6d8878]">
                          <Clock3 size={15} />
                        </span>
                        <div>
                          <p className="text-sm font-medium leading-5 text-[#53665c]">{evaluation.action}</p>
                          <p className="mt-1 text-xs text-[#89958e]">{evaluation.patchy_data_note}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {dataSource ? (
                          <span className="rounded-full bg-[#f2f5f3] px-2.5 py-1 text-[10px] font-medium text-[#6c7d73]">
                            {dataSource === "railradar_live" ? "RailRadar live" : "Stored fallback"}
                          </span>
                        ) : null}
                        {!isTripActive(trip) ? (
                          <p className="text-xs font-medium text-[#718078]">
                            Monitoring stopped — no more alerts will be sent
                          </p>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => checkLiveStatus(trip.trip_id)}
                              disabled={liveTripId === trip.trip_id}
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#dce6df] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#496b57] transition hover:border-[#9db6a4] hover:bg-[#f8fbf8] disabled:cursor-wait disabled:opacity-60"
                            >
                              {liveTripId === trip.trip_id ? (
                                <LoaderCircle className="animate-spin" size={14} />
                              ) : (
                                <Check size={14} />
                              )}
                              Check live status
                            </button>
                            <button
                              type="button"
                              onClick={() => stopMonitoring(trip.trip_id)}
                              disabled={stoppingTripId !== undefined}
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#dce6df] bg-[#f8faf8] px-3.5 py-2.5 text-xs font-semibold text-[#66766d] transition hover:border-[#b8c6bc] hover:bg-[#f1f5f1] disabled:cursor-wait disabled:opacity-60"
                            >
                              {stoppingTripId === trip.trip_id ? (
                                <LoaderCircle className="animate-spin" size={14} />
                              ) : null}
                              Stop Monitoring
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {liveError ? (
                      <p role="alert" className="mt-3 text-xs text-rose-700">{liveError}</p>
                    ) : null}
                    {stopError ? (
                      <p role="alert" className="mt-3 text-xs text-rose-700">{stopError}</p>
                    ) : null}

                    {isTripActive(trip) ? <details className="group mt-5 border-t border-[#edf0ed] pt-4">
                      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-medium text-[#74847b]">
                        <span className="inline-flex items-center gap-2">
                          <BellRing size={15} />
                          Test fog delay
                        </span>
                        <ChevronDown className="transition group-open:rotate-180" size={16} />
                      </summary>
                      <div className="mt-4 grid gap-3 rounded-2xl bg-[#f8faf8] p-4 sm:grid-cols-[1fr_1fr_1.2fr_auto] sm:items-end">
                        <label className="text-[11px] font-medium text-[#76867d]">
                          Train delay (min)
                          <input
                            type="number"
                            min="0"
                            value={simulatedDelay}
                            onChange={(event) => setSimulatedDelay(Number(event.target.value))}
                            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
                          />
                        </label>
                        <label className="text-[11px] font-medium text-[#76867d]">
                          Feed quiet (min)
                          <input
                            type="number"
                            min="0"
                            value={simulatedPingAge}
                            onChange={(event) => setSimulatedPingAge(Number(event.target.value))}
                            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
                          />
                        </label>
                        <label className="text-[11px] font-medium text-[#76867d]">
                          Fog level
                          <select
                            value={trip.fog_density}
                            onChange={(event) =>
                              setTransfers((current) =>
                                current.map((item) =>
                                  item.trip.trip_id === trip.trip_id
                                    ? { ...item, trip: { ...item.trip, fog_density: event.target.value } }
                                    : item,
                                ),
                              )
                            }
                            className="mt-1.5 block w-full rounded-lg border border-[#dfe7e1] bg-white px-2.5 py-2 text-sm text-[#354b3f]"
                          >
                            <option value="clear">Clear</option>
                            <option value="moderate">Moderate</option>
                            <option value="dense">Dense</option>
                          </select>
                        </label>
                        <button
                          type="button"
                          onClick={() => runSimulator(trip.trip_id, trip.fog_density)}
                          disabled={simulatorTripId === trip.trip_id}
                          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#e6efe9] px-3 py-2.5 text-xs font-semibold text-[#456851] transition hover:bg-[#dbe9df] disabled:opacity-60"
                        >
                          {simulatorTripId === trip.trip_id ? (
                            <LoaderCircle className="animate-spin" size={14} />
                          ) : (
                            <CloudFog size={14} />
                          )}
                          Simulate
                        </button>
                        {simulatorError ? (
                          <p role="alert" className="text-xs text-rose-700 sm:col-span-4">{simulatorError}</p>
                        ) : null}
                      </div>
                    </details> : null}
                    <OutcomeFeedbackDrawer
                      trip={trip}
                      walkTimeMin={evaluation.walk_time_min}
                    />
                  </div>
                </article>
              ))}
            </div>

            <p className="mt-6 flex items-start gap-2 text-xs leading-5 text-[#829089]">
              <ShieldCheck className="mt-0.5 shrink-0" size={14} />
              Live checks happen only when you tap the button. Fog Mode is not affiliated with Indian Railways.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
