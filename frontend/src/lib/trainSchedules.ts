export interface TrainSchedule {
  trainNumber: string;
  trainName: string;
  aliases: string[];
  from: string;
  to: string;
  departs: string;
  arrives: string;
  arrivesDayOffset: 0 | 1;
}

export interface TrainScheduleQuery {
  train: string;
  from?: string;
  to?: string;
}

export interface ScheduleResolution {
  schedule: TrainSchedule | null;
  candidates: TrainSchedule[];
  matchType: "train-number-route" | "train-name-route" | null;
}

export interface AutofillLeg {
  train: string;
  from: string;
  to: string;
  departure: string;
  arrival: string;
  arrivesDayOffset: 0 | 1;
  dirtyDeparts: boolean;
  dirtyArrives: boolean;
  lastAutofillKey: string;
}

export interface TransferScheduleMetadata {
  leg1_arr_day_offset: number;
  leg2_dep_day_offset: number;
  layover_min: number;
}

export const TRAIN_SCHEDULES: TrainSchedule[] = [
  {
    trainNumber: "12301",
    trainName: "Howrah Rajdhani",
    aliases: ["Howrah Rajdhani Express", "Howrah Rajdhani Up"],
    from: "HWH",
    to: "NDLS",
    departs: "16:50",
    arrives: "10:05",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12302",
    trainName: "Howrah Rajdhani",
    aliases: ["Howrah Rajdhani Express", "Howrah Rajdhani Down"],
    from: "NDLS",
    to: "HWH",
    departs: "16:55",
    arrives: "09:55",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12951",
    trainName: "Mumbai Rajdhani",
    aliases: ["Mumbai Rajdhani Express", "Mumbai Rajdhani Up"],
    from: "MMCT",
    to: "NDLS",
    departs: "17:00",
    arrives: "08:32",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12952",
    trainName: "Mumbai Rajdhani",
    aliases: ["Mumbai Rajdhani Express", "Mumbai Rajdhani Down"],
    from: "NDLS",
    to: "MMCT",
    departs: "16:55",
    arrives: "08:35",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12001",
    trainName: "Bhopal Shatabdi",
    aliases: ["Bhopal Shatabdi Express", "Bhopal Shatabdi Up"],
    from: "BPL",
    to: "NDLS",
    departs: "15:00",
    arrives: "23:20",
    arrivesDayOffset: 0,
  },
  {
    trainNumber: "12002",
    trainName: "Bhopal Shatabdi",
    aliases: ["Bhopal Shatabdi Express", "Bhopal Shatabdi Down"],
    from: "NDLS",
    to: "BPL",
    departs: "06:00",
    arrives: "14:25",
    arrivesDayOffset: 0,
  },
  {
    trainNumber: "12559",
    trainName: "Shiv Ganga Express",
    aliases: ["Shiv Ganga", "Shiv Ganga Express Up"],
    from: "BSB",
    to: "NDLS",
    departs: "19:25",
    arrives: "07:05",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12560",
    trainName: "Shiv Ganga Express",
    aliases: ["Shiv Ganga", "Shiv Ganga Express Down"],
    from: "NDLS",
    to: "BSB",
    departs: "20:05",
    arrives: "07:40",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12309",
    trainName: "Rajendra Nagar Rajdhani",
    aliases: ["Rajendra Nagar Express", "Rajendra Nagar Rajdhani Up"],
    from: "RJPB",
    to: "NDLS",
    departs: "19:10",
    arrives: "07:40",
    arrivesDayOffset: 1,
  },
  {
    trainNumber: "12310",
    trainName: "Rajendra Nagar Rajdhani",
    aliases: ["Rajendra Nagar Express", "Rajendra Nagar Rajdhani Down"],
    from: "NDLS",
    to: "RJPB",
    departs: "17:25",
    arrives: "05:10",
    arrivesDayOffset: 1,
  },
];

const STATION_ALIASES: Record<string, string> = {
  "howrah": "HWH",
  "howrah junction": "HWH",
  "hwh": "HWH",
  "new delhi": "NDLS",
  "new delhi railway station": "NDLS",
  "ndls": "NDLS",
  "kanpur central": "CNB",
  "cnb": "CNB",
  "prayagraj junction": "PRYJ",
  "prayagraj": "PRYJ",
  "pryj": "PRYJ",
  "varanasi junction": "BSB",
  "varanasi": "BSB",
  "bsb": "BSB",
  "patna junction": "PNBE",
  "patna": "PNBE",
  "pnbe": "PNBE",
  "lucknow charbagh": "LKO",
  "lucknow": "LKO",
  "lko": "LKO",
  "jaipur junction": "JP",
  "jaipur": "JP",
  "jp": "JP",
  "madhupur": "MDP",
  "madhupur junction": "MDP",
  "mdp": "MDP",
  "mumbai central": "MMCT",
  "mmct": "MMCT",
  "bhopal": "BPL",
  "bhopal junction": "BPL",
  "bpl": "BPL",
  "rani kamalapati": "RKMP",
  "rkmp": "RKMP",
  "rajendra nagar terminal": "RJPB",
  "rajendra nagar": "RJPB",
  "rjpb": "RJPB",
};

function normalizedWords(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeStation(value: string): string {
  const parentheticalCode = value.match(/\(([a-z0-9]{2,6})\)\s*$/i)?.[1];
  const bulletCode = value.match(/[·•]\s*([a-z0-9]{2,6})\s*$/i)?.[1];
  const station = parentheticalCode ?? bulletCode ?? value;
  const words = normalizedWords(station);
  return STATION_ALIASES[words] ?? (/^[a-z0-9]{2,6}$/i.test(words) ? words.toUpperCase() : words);
}

export function normalizeTrainName(value: string): string {
  return normalizedWords(value.replace(/^\s*\d{4,6}\s*(?:[·•—–-]\s*)?/, ""));
}

function trainNumberFrom(value: string): string | null {
  return value.trim().match(/^\d{4,6}(?=\D|$)/)?.[0] ?? null;
}

function scheduleMatchesName(schedule: TrainSchedule, query: string): boolean {
  if (!query) return false;
  const normalizedQuery = normalizeTrainName(query);
  return [schedule.trainName, ...schedule.aliases].some(
    (name) => normalizeTrainName(name) === normalizedQuery,
  );
}

function matchesRoute(schedule: TrainSchedule, from: string, to: string): boolean {
  return normalizeStation(schedule.from) === from && normalizeStation(schedule.to) === to;
}

export function resolveTrainSchedule(
  query: TrainScheduleQuery,
  schedules: readonly TrainSchedule[] = TRAIN_SCHEDULES,
): ScheduleResolution {
  const from = query.from ? normalizeStation(query.from) : "";
  const to = query.to ? normalizeStation(query.to) : "";
  const trainNumber = trainNumberFrom(query.train);
  const hasCompleteRoute = Boolean(from && to);

  if (trainNumber && hasCompleteRoute) {
    const numberRouteMatches = schedules.filter(
      (schedule) => schedule.trainNumber === trainNumber && matchesRoute(schedule, from, to),
    );
    if (numberRouteMatches.length === 1) {
      return { schedule: numberRouteMatches[0], candidates: [], matchType: "train-number-route" };
    }
    if (numberRouteMatches.length > 1) {
      return { schedule: null, candidates: numberRouteMatches, matchType: null };
    }
  }

  const nameQuery = query.train.replace(/^\s*\d{4,6}\s*(?:[·•—–-]\s*)?/, "").trim();
  const nameMatches = schedules.filter((schedule) => scheduleMatchesName(schedule, nameQuery));
  const nameRouteMatches = hasCompleteRoute
    ? nameMatches.filter((schedule) => matchesRoute(schedule, from, to))
    : [];
  if (nameRouteMatches.length === 1) {
    return { schedule: nameRouteMatches[0], candidates: [], matchType: "train-name-route" };
  }
  if (nameRouteMatches.length > 1) {
    return { schedule: null, candidates: nameRouteMatches, matchType: null };
  }

  return {
    schedule: null,
    candidates: nameMatches.length > 1 ? nameMatches : [],
    matchType: null,
  };
}

export function scheduleAutofillKey(leg: Pick<AutofillLeg, "train" | "from" | "to">): string {
  return JSON.stringify([
    normalizeTrainName(leg.train),
    normalizeStation(leg.from),
    normalizeStation(leg.to),
  ]);
}

export function inferArrivesDayOffset(departs: string, arrives: string): 0 | 1 {
  const departureMinutes = parseClockMinutes(departs);
  const arrivalMinutes = parseClockMinutes(arrives);
  return departureMinutes !== null && arrivalMinutes !== null && arrivalMinutes < departureMinutes ? 1 : 0;
}

export function applyScheduleAutofill<T extends AutofillLeg>(
  leg: T,
  schedule: TrainSchedule | null,
): T {
  const key = scheduleAutofillKey(leg);
  if (key === leg.lastAutofillKey) return leg;
  if (!schedule) return { ...leg, lastAutofillKey: key };

  const departure = leg.dirtyDeparts ? leg.departure : schedule.departs;
  const arrival = leg.dirtyArrives ? leg.arrival : schedule.arrives;
  return {
    ...leg,
    departure,
    arrival,
    arrivesDayOffset: leg.dirtyArrives
      ? inferArrivesDayOffset(departure, arrival)
      : schedule.arrivesDayOffset,
    lastAutofillKey: key,
  };
}

export function getTransferScheduleMetadata(
  legs: readonly Pick<AutofillLeg, "departure" | "arrival" | "arrivesDayOffset">[],
  transferIndex: number,
): TransferScheduleMetadata {
  const timeline: Array<{ departureDayOffset: number; arrivalDayOffset: number; arrivalAbsolute: number; departureAbsolute: number }> = [];
  for (const [index, leg] of legs.entries()) {
    const departureMinutes = parseClockMinutes(leg.departure) ?? 0;
    const arrivalMinutes = parseClockMinutes(leg.arrival) ?? 0;
    const previousArrival = timeline[index - 1]?.arrivalAbsolute;
    const departureDayOffset = previousArrival === undefined
      ? 0
      : Math.max(0, Math.ceil((previousArrival - departureMinutes) / 1440));
    const departureAbsolute = departureDayOffset * 1440 + departureMinutes;
    const arrivalDayOffset = departureDayOffset + leg.arrivesDayOffset;
    timeline.push({
      departureDayOffset,
      arrivalDayOffset,
      departureAbsolute,
      arrivalAbsolute: arrivalDayOffset * 1440 + arrivalMinutes,
    });
  }

  const arriving = timeline[transferIndex];
  const connecting = timeline[transferIndex + 1];
  if (!arriving || !connecting) {
    return { leg1_arr_day_offset: 0, leg2_dep_day_offset: 0, layover_min: 0 };
  }
  return {
    leg1_arr_day_offset: arriving.arrivalDayOffset,
    leg2_dep_day_offset: connecting.departureDayOffset,
    layover_min: Math.max(0, connecting.departureAbsolute - arriving.arrivalAbsolute),
  };
}

function parseClockMinutes(value: string): number | null {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}