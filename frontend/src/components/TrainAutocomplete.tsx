"use client";

import { useMemo } from "react";
import AutocompleteField from "@/components/AutocompleteField";
import type { AutocompleteOption } from "@/components/AutocompleteField";
import type { RailRadarTrain } from "@/lib/api";
import { normalizeTrainIdentity } from "@/lib/journeyValidation";

interface TrainAutocompleteProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  fromCode: string;
  toCode: string;
  liveTrains?: RailRadarTrain[];
  lookupLoading?: boolean;
  onLiveTrainSelect?: (train: RailRadarTrain) => void;
  excludedTrainIdentities?: string[];
  error?: string;
}

function searchText(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function trainMatchRank(train: Pick<RailRadarTrain, "train_number" | "train_name">, query: string): number | null {
  if (!query) return 0;
  const number = searchText(train.train_number);
  const name = searchText(train.train_name);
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
  fromCode,
  toCode,
  liveTrains = [],
  lookupLoading = false,
  onLiveTrainSelect,
  excludedTrainIdentities = [],
  error,
}: TrainAutocompleteProps) {
  const hasValidRoute = /^[A-Z0-9]{2,6}$/.test(fromCode) && /^[A-Z0-9]{2,6}$/.test(toCode);
  const options = useMemo<AutocompleteOption[]>(() => {
    if (!hasValidRoute) return [];

    const query = searchText(value);
    const excluded = new Set(excludedTrainIdentities);
    const liveOptions = liveTrains
      .flatMap((train) => {
        const rank = trainMatchRank(train, query);
        if (rank === null) return [];
        return [{ train, score: rank }];
      })
      .sort((left, right) => left.score - right.score || left.train.train_name.localeCompare(right.train.train_name))
      .map(({ train }) => ({
        value: `${train.train_number} · ${train.train_name}`,
        label: `${train.train_number} — ${train.train_name}`,
        detail: `${train.departure_time || "--:--"} → ${train.arrival_time || "--:--"} · ${train.status}`,
      }))
      .filter((option) => !excluded.has(normalizeTrainIdentity(option.value)));
    return liveOptions.slice(0, 8);
  }, [excludedTrainIdentities, hasValidRoute, liveTrains, value]);

  const suggestionHint = !hasValidRoute
    ? "Enter both From and Destination stations to see trains on this route."
    : lookupLoading
      ? `Loading trains from ${fromCode} to ${toCode}...`
      : liveTrains.length > 0
        ? `Trains for ${fromCode} → ${toCode} · type to filter or enter any train`
        : `No trains found for ${fromCode} → ${toCode}. You can type a train number manually.`;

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