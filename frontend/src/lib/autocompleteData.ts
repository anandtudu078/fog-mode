export interface StationEntry {
  code: string;
  name: string;
  city: string;
}

export interface TrainEntry {
  number: string;
  name: string;
  source: string;
  destination: string;
}

export interface AutocompleteData {
  stations: StationEntry[];
  trains: TrainEntry[];
}

export const FALLBACK_AUTOCOMPLETE_DATA: AutocompleteData = {
  stations: [
    { code: "NDLS", name: "New Delhi", city: "Delhi" },
    { code: "HWH", name: "Howrah Junction", city: "Howrah" },
    { code: "CNB", name: "Kanpur Central", city: "Kanpur" },
    { code: "PRYJ", name: "Prayagraj Junction", city: "Prayagraj" },
    { code: "BSB", name: "Varanasi Junction", city: "Varanasi" },
    { code: "PNBE", name: "Patna Junction", city: "Patna" },
    { code: "MDP", name: "Madhupur Junction", city: "Madhupur" },
    { code: "MMCT", name: "Mumbai Central", city: "Mumbai" },
  ],
  trains: [
    { number: "12301", name: "Howrah Rajdhani", source: "HWH", destination: "NDLS" },
    { number: "12302", name: "Howrah Rajdhani", source: "NDLS", destination: "HWH" },
    { number: "12951", name: "Mumbai Rajdhani", source: "MMCT", destination: "NDLS" },
    { number: "12952", name: "Mumbai Rajdhani", source: "NDLS", destination: "MMCT" },
    { number: "12001", name: "Bhopal Shatabdi", source: "BPL", destination: "NDLS" },
    { number: "12002", name: "Bhopal Shatabdi", source: "NDLS", destination: "BPL" },
    { number: "12559", name: "Shiv Ganga Express", source: "BSB", destination: "NDLS" },
    { number: "12560", name: "Shiv Ganga Express", source: "NDLS", destination: "BSB" },
  ],
};

let cachedDataPromise: Promise<AutocompleteData> | undefined;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeStations(value: unknown): StationEntry[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const code = nonEmptyString(entry.code)?.toUpperCase();
    const name = nonEmptyString(entry.name);
    if (!code || !name) return [];
    return [{ code, name, city: nonEmptyString(entry.city) ?? name }];
  });
}

function normalizeTrains(value: unknown): TrainEntry[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const number = nonEmptyString(entry.number);
    const name = nonEmptyString(entry.name);
    const source = nonEmptyString(entry.source);
    const destination = nonEmptyString(entry.destination);
    if (!number || !name || !source || !destination) return [];
    return [{ number, name, source, destination }];
  });
}

async function loadJson(path: string): Promise<unknown> {
  try {
    const response = await fetch(path, { cache: "force-cache" });
    if (!response.ok) return null;
    return await response.json() as unknown;
  } catch {
    return null;
  }
}

async function loadData(): Promise<AutocompleteData> {
  const [stationJson, trainJson] = await Promise.all([
    loadJson("/data/stations.json"),
    loadJson("/data/trains.json"),
  ]);
  const stations = normalizeStations(stationJson);
  const trains = normalizeTrains(trainJson);

  return {
    stations: stations.length ? stations : FALLBACK_AUTOCOMPLETE_DATA.stations,
    trains: trains.length ? trains : FALLBACK_AUTOCOMPLETE_DATA.trains,
  };
}

export function loadAutocompleteData(): Promise<AutocompleteData> {
  if (!cachedDataPromise) {
    cachedDataPromise = loadData().catch(() => FALLBACK_AUTOCOMPLETE_DATA);
  }
  return cachedDataPromise;
}