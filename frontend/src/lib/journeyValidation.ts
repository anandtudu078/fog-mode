import type { StationEntry } from "@/lib/autocompleteData";
import { normalizeStation } from "@/lib/trainSchedules";

export interface JourneyRouteLeg {
  from: string;
  to: string;
  train: string;
}

export interface JourneyRouteIssue {
  legIndex: number;
  field: "from" | "to" | "train";
  message: string;
}

export function normalizeStationIdentity(value: string, stations: StationEntry[] = []): string {
  const trimmed = value.trim();
  if (!trimmed) return "";

  const normalized = normalizeStation(trimmed);
  const station = stations.find((entry) => [entry.code, entry.name, entry.city]
    .some((candidate) => normalizeStation(candidate) === normalized));
  return (station?.code ?? normalized).trim().replace(/\s+/g, " ").toLocaleUpperCase();
}

export function normalizeTrainIdentity(value: string): string {
  const trimmed = value.trim().toLocaleUpperCase();
  if (!trimmed) return "";

  const trainNumber = trimmed.match(/(?:^|\D)(\d{4,6})(?!\d)/)?.[1];
  return trainNumber ? `NUMBER:${trainNumber}` : `NAME:${trimmed.replace(/\s+/g, " ")}`;
}

export function getJourneyRouteIssues(
  legs: readonly JourneyRouteLeg[],
  stations: StationEntry[] = [],
): JourneyRouteIssue[] {
  const issues: JourneyRouteIssue[] = [];
  const visitedStations = new Map<string, number>();
  const selectedTrains = new Map<string, number>();

  legs.forEach((leg, index) => {
    const from = normalizeStationIdentity(leg.from, stations);
    const to = normalizeStationIdentity(leg.to, stations);
    const train = normalizeTrainIdentity(leg.train);

    if (index === 0 && from) visitedStations.set(from, index);
    if (index > 0) {
      const previousDestination = normalizeStationIdentity(legs[index - 1].to, stations);
      if (from && previousDestination && from !== previousDestination) {
        issues.push({
          legIndex: index,
          field: "from",
          message: `Start this leg at the previous destination (${legs[index - 1].to.trim()}).`,
        });
      }
    }

    if (from && to && from === to) {
      issues.push({
        legIndex: index,
        field: "to",
        message: "Choose a destination different from this leg’s starting station.",
      });
    } else if (to && visitedStations.has(to)) {
      const earlierLeg = visitedStations.get(to) ?? 0;
      issues.push({
        legIndex: index,
        field: "to",
        message: `This repeats a station from Leg ${earlierLeg + 1}; choose a different destination.`,
      });
    }
    if (to && !visitedStations.has(to)) visitedStations.set(to, index);

    if (train && selectedTrains.has(train)) {
      const earlierLeg = selectedTrains.get(train) ?? 0;
      issues.push({
        legIndex: index,
        field: "train",
        message: `This train is already selected on Leg ${earlierLeg + 1}. Choose a different train.`,
      });
    } else if (train) {
      selectedTrains.set(train, index);
    }
  });

  return issues;
}