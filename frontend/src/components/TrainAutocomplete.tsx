"use client";

import { useMemo } from "react";
import AutocompleteField from "@/components/AutocompleteField";
import type { AutocompleteOption } from "@/components/AutocompleteField";
import type { RailRadarTrain } from "@/lib/api";
import type { TrainEntry } from "@/lib/autocompleteData";
import { normalizeTrainIdentity } from "@/lib/journeyValidation";
import { normalizeStation } from "@/lib/trainSchedules";

interface TrainAutocompleteProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  trains: TrainEntry[];
  origin: string;
  destination: string;
  liveTrains?: RailRadarTrain[];
  lookupLoading?: boolean;
  lookupDate?: string;
  lookupMessage?: string | null;
  onLiveTrainSelect?: (train: RailRadarTrain) => void;
  excludedTrainIdentities?: string[];
  error?: string;
}

function searchText(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function trainMatchRank(train: TrainEntry, query: string): number | null {
  if (!query) return 0;
  const number = searchText(train.number);
  const name = searchText(train.name);
  if (number === query) return 0;
  if (name === query) return 1;
  if (number.startsWith(query)) return 2;
  if (name.startsWith(query)) return 3;
  if (number.includes(query)) return 4;
  if (name.includes(query)) return 5;
  return null;
}

export default function TrainAutocomplete({
  id,
  label,
  value,
  onChange,
  trains,
  origin,
  destination,
  liveTrains = [],
  lookupLoading = false,
  lookupDate,
  lookupMessage,
  onLiveTrainSelect,
  excludedTrainIdentities = [],
  error,
}: TrainAutocompleteProps) {
  const options = useMemo<AutocompleteOption[]>(() => {
    const query = searchText(value);
    const excluded = new Set(excludedTrainIdentities);
    const normalizedOrigin = origin ? normalizeStation(origin) : "";
    const normalizedDestination = destination ? normalizeStation(destination) : "";
    const liveOptions = liveTrains
      .flatMap((train) => {
        const rank = trainMatchRank({
          number: train.train_number,
          name: train.train_name,
          source: origin,
          destination,
        }, query);
        if (rank === null) return [];
        return [{ train, score: rank }];
      })
      .sort((left, right) => left.score - right.score || left.train.train_name.localeCompare(right.train.train_name))
      .map(({ train }) => ({
        value: `${train.train_number} · ${train.train_name}`,
        label: `${train.train_number} — ${train.train_name}`,
        detail: `${train.departs || "--:--"} → ${train.arrives || "--:--"} · ${train.live_status}`,
      }))
      .filter((option) => !excluded.has(normalizeTrainIdentity(option.value)));
    const liveValues = new Set(liveOptions.map((option) => option.value));
    const sampleOptions = trains
      .flatMap((train) => {
        const rank = trainMatchRank(train, query);
        if (rank === null) return [];
        const source = normalizeStation(train.source);
        const destinationCode = normalizeStation(train.destination);
        const routeBoost = normalizedOrigin && normalizedDestination
          && source === normalizedOrigin && destinationCode === normalizedDestination
          ? -3
          : normalizedOrigin && source === normalizedOrigin
            ? -1
            : normalizedDestination && destinationCode === normalizedDestination
              ? -1
              : 0;
        return [{ train, score: rank * 10 + routeBoost }];
      })
      .sort((left, right) => left.score - right.score || left.train.name.localeCompare(right.train.name))
      .map(({ train }) => ({
        value: `${train.number} · ${train.name}`,
        label: `${train.number} — ${train.name}`,
        detail: `${train.source} → ${train.destination} · sample schedule`,
      }))
      .filter((option) => !liveValues.has(option.value) && !excluded.has(normalizeTrainIdentity(option.value)));

    return [...liveOptions, ...sampleOptions].slice(0, 8);
  }, [destination, excludedTrainIdentities, liveTrains, origin, trains, value]);

  const suggestionHint = lookupLoading
    ? `Finding trains for ${lookupDate ?? "your travel date"}…`
    : liveTrains.length > 0
      ? `RailRadar trains for ${lookupDate ?? "this date"} · type to filter or enter any train`
      : lookupMessage
        ? `${lookupMessage} Manual train entry is available.`
        : "Choose From and Destination for date-specific trains · type any train manually";

  return (
    <AutocompleteField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      onSelectOption={(option) => {
        const selectedTrain = liveTrains.find(
          (train) => `${train.train_number} · ${train.train_name}` === option.value,
        );
        if (selectedTrain) onLiveTrainSelect?.(selectedTrain);
      }}
      options={options}
      placeholder="Train name or number"
      suggestionHint={suggestionHint}
      error={error}
    />
  );
}