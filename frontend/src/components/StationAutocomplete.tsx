"use client";

import { useMemo } from "react";
import AutocompleteField from "@/components/AutocompleteField";
import type { AutocompleteOption } from "@/components/AutocompleteField";
import type { StationEntry } from "@/lib/autocompleteData";

interface StationAutocompleteProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  stations: StationEntry[];
  placeholder?: string;
  readOnly?: boolean;
  error?: string;
}

function searchText(value: string): string {
  return value.trim().toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function matchRank(station: StationEntry, query: string): number | null {
  if (!query) return 0;
  const code = searchText(station.code);
  const name = searchText(station.name);
  const city = searchText(station.city);
  if (code === query) return 0;
  if (name === query) return 1;
  if (code.startsWith(query)) return 2;
  if (name.startsWith(query)) return 3;
  if (city === query) return 4;
  if (city.startsWith(query)) return 5;
  if (code.includes(query)) return 6;
  if (name.includes(query)) return 7;
  if (city.includes(query)) return 8;
  return null;
}

export default function StationAutocomplete({
  id,
  label,
  value,
  onChange,
  stations,
  placeholder = "Station name or code",
  readOnly = false,
  error,
}: StationAutocompleteProps) {
  const options = useMemo<AutocompleteOption[]>(() => {
    const query = searchText(value.replace(/\s*\([a-z0-9]{2,6}\)\s*$/i, ""));
    return stations
      .flatMap((station) => {
        const rank = matchRank(station, query);
        return rank === null ? [] : [{ rank, station }];
      })
      .sort((left, right) => left.rank - right.rank || left.station.name.localeCompare(right.station.name))
      .slice(0, 8)
      .map(({ station }) => ({
        value: `${station.name} (${station.code})`,
        label: `${station.code} — ${station.name}`,
        detail: station.city && searchText(station.city) !== searchText(station.name) ? station.city : undefined,
      }));
  }, [stations, value]);

  return (
    <AutocompleteField
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      suggestionHint="Sample station suggestions · type any station"
      readOnly={readOnly}
      error={error}
    />
  );
}