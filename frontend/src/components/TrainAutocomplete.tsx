"use client";

import { useMemo } from "react";
import AutocompleteField from "@/components/AutocompleteField";
import type { AutocompleteOption } from "@/components/AutocompleteField";
import type { TrainEntry } from "@/lib/autocompleteData";
import { normalizeStation } from "@/lib/trainSchedules";

interface TrainAutocompleteProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  trains: TrainEntry[];
  origin: string;
  destination: string;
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
  error,
}: TrainAutocompleteProps) {
  const options = useMemo<AutocompleteOption[]>(() => {
    const query = searchText(value);
    const normalizedOrigin = origin ? normalizeStation(origin) : "";
    const normalizedDestination = destination ? normalizeStation(destination) : "";

    return trains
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
      .slice(0, 8)
      .map(({ train }) => ({
        value: `${train.number} · ${train.name}`,
        label: `${train.number} — ${train.name}`,
        detail: `${train.source} → ${train.destination}`,
      }));
  }, [destination, origin, trains, value]);

  return (
    <AutocompleteField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      placeholder="Train name or number"
      suggestionHint="Sample train suggestions · type any train"
      error={error}
    />
  );
}