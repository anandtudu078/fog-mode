"""Build compact winter delay profiles from the archived railway CSV files."""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import tempfile
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATA_DIR = Path(r"D:\archive (1)")
DEFAULT_OUTPUT = ROOT / "backend" / "historical_profiles.json"
MAX_OUTPUT_BYTES = 2_000_000

CORRIDOR_STATIONS = {
    "DELHI_PATNA_HWH": ["PNBE", "RJPB", "HWH", "SDAH", "KOAA", "GAYA"],
    "DELHI_NORTHEAST": ["GKP", "CPR", "DBG", "GHY", "NJP", "KIR", "KYQ"],
    "DELHI_MALDA_WB": ["MLDT", "NFK", "RPH", "BWN", "AZ"],
    "HWH_DEHRADUN": ["DDN", "YNRK", "HW", "ROOR"],
    "PUNJAB_EAST": ["UMB", "ASR", "LDH", "JAT", "FZR", "PTK", "CDG"],
    "RAJASTHAN_DELHI_EAST": ["JP", "AGC", "MTJ", "AII", "BKN", "JU", "GGC", "BKI"],
    "DELHI_UP_TRUNK": ["LKO", "CNB", "PRYJ", "BSB", "DDU", "AGC", "TUNDLA", "ALD"],
    "JHARKHAND_BELT": ["DHN", "RNC", "HTE", "TATA", "BKSC", "JSME", "KQR", "GMO", "ASN", "CRP"],
}
CORRIDOR_ORDER = tuple(CORRIDOR_STATIONS) + ("DEFAULT_NON_FOG",)
JUNCTION_BASE_MINUTES = {
    "NDLS": 24,
    "DLI": 20,
    "ANVT": 22,
    "CNB": 20,
    "PRYJ": 21,
    "DDU": 22,
    "PNBE": 19,
    "HWH": 24,
    "SDAH": 22,
    "LKO": 18,
    "GKP": 18,
    "UMB": 18,
    "DHN": 18,
    "RNC": 17,
    "HTE": 18,
    "TATA": 20,
    "BKSC": 16,
    "JSME": 17,
    "KQR": 15,
    "GMO": 16,
}


def normalize_train_id(value: Any) -> str:
    digits = "".join(character for character in str(value or "").strip() if character.isdigit())
    return str(int(digits)) if digits else ""


def normalize_station_no(value: Any) -> str:
    value = str(value or "").strip()
    if value.isdigit():
        return str(int(value))
    return value.upper()


def parse_delay(value: Any) -> int | None:
    """Return a whole-minute delay; negative finite values represent early running."""
    try:
        number = float(str(value or "").strip())
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(number):
        return None
    return int(round(number))


def winter_date(value: Any) -> date | None:
    text = str(value or "").strip()[:10]
    try:
        parsed = date.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.month in (12, 1, 2) else None


def counter_quantile(counts: Counter[int], rank: int) -> int:
    seen = 0
    for value, count in sorted(counts.items()):
        seen += count
        if seen >= rank:
            return value
    return 0


def median_from_counts(counts: Counter[int]) -> float:
    sample_count = sum(counts.values())
    if not sample_count:
        return 0
    lower = counter_quantile(counts, (sample_count + 1) // 2)
    upper = counter_quantile(counts, sample_count // 2 + 1)
    return (lower + upper) / 2


def percentile90_from_counts(counts: Counter[int]) -> int:
    sample_count = sum(counts.values())
    if not sample_count:
        return 0
    return counter_quantile(counts, math.ceil(sample_count * 0.9))


def infer_corridor(station_codes: set[str]) -> str:
    scores = [
        (sum(code in station_codes for code in CORRIDOR_STATIONS[name]), -index, name)
        for index, name in enumerate(CORRIDOR_STATIONS)
    ]
    best_score, _, best_name = max(scores)
    return best_name if best_score else "DEFAULT_NON_FOG"


def _read_csv(path: Path, required: set[str]):
    file_handle = path.open(encoding="utf-8-sig", newline="")
    reader = csv.DictReader(file_handle)
    missing = required.difference(reader.fieldnames or ())
    if missing:
        file_handle.close()
        raise ValueError(f"{path} is missing required columns: {', '.join(sorted(missing))}")
    return file_handle, reader


def _station_sort_key(value: str) -> tuple[int, int | str]:
    return (0, int(value)) if value.isdigit() else (1, value)


def _profile_stats(
    delay_counts: Counter[int], recovery_counts: Counter[int], sample_count: int
) -> dict[str, int | float]:
    recovery_samples = sum(recovery_counts.values())
    recovery_tenths = median_from_counts(recovery_counts) if recovery_samples else 0
    return {
        "median_delay_min": median_from_counts(delay_counts),
        "p90_delay_min": percentile90_from_counts(delay_counts),
        "recovery_rate_min_per_100km": round(recovery_tenths / 10, 1),
        "winter_samples": sample_count,
    }


def load_schedule(data_dir: Path) -> tuple[dict[str, dict[str, float]], dict[str, str], dict[str, str]]:
    distance_by_train: dict[str, dict[str, float]] = defaultdict(dict)
    stations_by_train: dict[str, set[str]] = defaultdict(set)
    display_number_by_train: dict[str, str] = {}
    path = data_dir / "combined_schedule.csv"
    handle, reader = _read_csv(
        path, {"station_no", "station_name", "distance_from_origin", "train_no"}
    )
    try:
        for row in reader:
            train_key = normalize_train_id(row.get("train_no"))
            if not train_key:
                continue
            display_number_by_train.setdefault(train_key, str(row.get("train_no", "")).strip())
            station_no = normalize_station_no(row.get("station_no"))
            station_name = str(row.get("station_name") or "").strip().upper()
            try:
                distance = float(row.get("distance_from_origin", ""))
            except (TypeError, ValueError, OverflowError):
                distance = math.nan
            if station_no and math.isfinite(distance):
                distance_by_train[train_key][station_no] = distance
            if station_name:
                stations_by_train[train_key].add(station_name)
    finally:
        handle.close()

    corridor_by_train = {
        train_key: infer_corridor(stations)
        for train_key, stations in stations_by_train.items()
    }
    return distance_by_train, corridor_by_train, display_number_by_train


def load_train_details(data_dir: Path) -> tuple[dict[str, str], dict[str, str]]:
    names: dict[str, str] = {}
    types: dict[str, str] = {}
    path = data_dir / "train_details.csv"
    handle, reader = _read_csv(path, {"train_no", "train_name", "type_code"})
    try:
        for row in reader:
            train_key = normalize_train_id(row.get("train_no"))
            if train_key:
                names.setdefault(train_key, str(row.get("train_name") or "").strip())
                types.setdefault(train_key, str(row.get("type_code") or "").strip())
    finally:
        handle.close()
    return names, types


def build_profiles(data_dir: Path, max_output_bytes: int = MAX_OUTPUT_BYTES) -> tuple[dict[str, Any], int, int]:
    distance_by_train, corridor_by_train, display_number_by_train = load_schedule(data_dir)
    train_names, train_types = load_train_details(data_dir)

    train_delays: dict[str, Counter[int]] = defaultdict(Counter)
    train_recoveries: dict[str, Counter[int]] = defaultdict(Counter)
    corridor_delays: dict[str, Counter[int]] = defaultdict(Counter)
    corridor_recoveries: dict[str, Counter[int]] = defaultdict(Counter)
    corridor_samples: Counter[str] = Counter()
    national_delays: Counter[int] = Counter()
    national_recoveries: Counter[int] = Counter()
    winter_rows_processed = 0
    winter_rows_skipped = 0

    path = data_dir / "combined_delay.csv"
    handle, reader = _read_csv(path, {"date", "station_no", "station_name", "delay", "train_no"})
    run_key: tuple[str, str] | None = None
    run_is_winter = False
    run_stops: dict[str, int] = {}

    def finish_run(train_key: str, is_winter: bool, stops: dict[str, int]) -> None:
        if not is_winter or not train_key or len(stops) < 2:
            return
        distances = distance_by_train.get(train_key, {})
        corridor = corridor_by_train.get(train_key, "DEFAULT_NON_FOG")
        ordered_stops = sorted(stops.items(), key=lambda item: _station_sort_key(item[0]))
        for (previous_station, previous_delay), (station, delay) in zip(
            ordered_stops, ordered_stops[1:]
        ):
            previous_distance = distances.get(previous_station)
            current_distance = distances.get(station)
            if previous_distance is None or current_distance is None:
                continue
            segment_km = current_distance - previous_distance
            minutes_recovered = previous_delay - delay
            if segment_km <= 0 or minutes_recovered <= 0:
                continue
            rate_tenths = int(round(minutes_recovered * 1000 / segment_km))
            train_recoveries[train_key][rate_tenths] += 1
            corridor_recoveries[corridor][rate_tenths] += 1
            national_recoveries[rate_tenths] += 1

    try:
        for row in reader:
            train_raw = str(row.get("train_no") or "").strip()
            train_key = normalize_train_id(train_raw)
            date_text = str(row.get("date") or "").strip()
            next_run_key = (train_key, date_text)
            if next_run_key != run_key:
                if run_key is not None:
                    finish_run(run_key[0], run_is_winter, run_stops)
                run_key = next_run_key
                run_is_winter = winter_date(date_text) is not None
                run_stops = {}
            if not run_is_winter:
                continue

            delay = parse_delay(row.get("delay"))
            if delay is None:
                winter_rows_skipped += 1
                continue
            winter_rows_processed += 1
            if not train_key:
                continue

            display_number_by_train.setdefault(train_key, train_raw)
            corridor = corridor_by_train.get(train_key, "DEFAULT_NON_FOG")
            station = normalize_station_no(row.get("station_no"))
            train_delays[train_key][delay] += 1
            corridor_delays[corridor][delay] += 1
            corridor_samples[corridor] += 1
            national_delays[delay] += 1
            if station:
                run_stops[station] = delay
        if run_key is not None:
            finish_run(run_key[0], run_is_winter, run_stops)
    finally:
        handle.close()

    train_profiles: dict[str, dict[str, Any]] = {}
    for train_key, delay_counts in train_delays.items():
        train_number = display_number_by_train.get(train_key) or train_key
        profile: dict[str, Any] = {
            "name": train_names.get(train_key) or train_number,
            **_profile_stats(delay_counts, train_recoveries[train_key], sum(delay_counts.values())),
            "corridor": corridor_by_train.get(train_key, "DEFAULT_NON_FOG"),
        }
        type_code = train_types.get(train_key)
        if type_code:
            profile["type_code"] = type_code
        train_profiles[train_number] = profile

    corridors: dict[str, dict[str, Any]] = {}
    for corridor in CORRIDOR_ORDER:
        delay_counts = corridor_delays[corridor]
        recovery_counts = corridor_recoveries[corridor]
        if corridor == "DEFAULT_NON_FOG":
            delay_counts = national_delays
            recovery_counts = national_recoveries
        elif not delay_counts:
            delay_counts = national_delays
            recovery_counts = national_recoveries
        profile = _profile_stats(
            delay_counts,
            recovery_counts,
            corridor_samples[corridor] if corridor != "DEFAULT_NON_FOG" else sum(national_delays.values()),
        )
        profile["corridor"] = corridor
        profile["station_codes"] = CORRIDOR_STATIONS.get(corridor, [])
        corridors[corridor] = profile

    profiles: dict[str, Any] = {
        "metadata": {
            "title": "Winter delay profiles derived from archived railway data",
            "source_note": (
                "Delay percentiles and recovery rates are calculated from the supplied Kaggle CSVs; "
                "station crossing baselines remain planning estimates, not official indoor-routing data."
            ),
            "delay_source": "combined_delay.csv; valid December, January, and February observations",
            "delay_percentile_method": "median of whole-minute observations and nearest-rank p90",
            "recovery_method": "median positive delay reduction per 100 km between consecutive observed valid stops, ordered by schedule",
            "negative_delay_note": "Negative finite source values are retained as early-running observations; blank and non-finite values are excluded.",
            "empty_corridor_fallback": "National winter aggregate; winter_samples remains zero for that corridor.",
            "recovery_rate_unit": "minutes per 100 km",
            "distance_unit": "km",
            "delay_unit": "minutes",
        },
        "trains": train_profiles,
        "corridors": corridors,
        "junctions": {
            station: {"base_platform_crossing_min": minutes}
            for station, minutes in JUNCTION_BASE_MINUTES.items()
        },
    }

    # Keep profiles with observed fog-corridor coverage first if the 2 MB cap is reached.
    ranked_train_items = sorted(
        train_profiles.items(),
        key=lambda item: (
            item[1]["corridor"] == "DEFAULT_NON_FOG",
            -item[1]["winter_samples"],
            item[0],
        ),
    )
    profiles["trains"] = dict(ranked_train_items)
    encoded = json.dumps(profiles, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    while len(encoded) > max_output_bytes and profiles["trains"]:
        excess = len(encoded) - max_output_bytes
        without_trains = json.dumps(
            {**profiles, "trains": {}}, ensure_ascii=False, separators=(",", ":")
        ).encode("utf-8")
        average_entry_bytes = max(1, (len(encoded) - len(without_trains)) // len(profiles["trains"]))
        remove_count = max(1, math.ceil(excess / average_entry_bytes))
        keep_count = max(0, len(profiles["trains"]) - remove_count)
        profiles["trains"] = dict(ranked_train_items[:keep_count])
        encoded = json.dumps(profiles, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) > max_output_bytes:
        raise ValueError(f"Non-train profiles alone exceed the {max_output_bytes}-byte output limit")

    return profiles, winter_rows_processed, winter_rows_skipped


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--max-bytes", type=int, default=MAX_OUTPUT_BYTES)
    arguments = parser.parse_args()

    profiles, winter_rows_processed, winter_rows_skipped = build_profiles(
        arguments.data_dir, arguments.max_bytes
    )
    encoded = json.dumps(profiles, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", dir=arguments.output.parent, prefix=".winter_profiles_", suffix=".tmp", delete=False
        ) as temporary_file:
            temporary_path = Path(temporary_file.name)
            temporary_file.write(encoded)
        os.replace(temporary_path, arguments.output)
    finally:
        if temporary_path is not None and temporary_path.exists():
            temporary_path.unlink()

    print(f"Winter rows processed (valid delays): {winter_rows_processed:,}")
    print(f"Winter rows skipped (blank/invalid delays): {winter_rows_skipped:,}")
    print(f"Trains profiled: {len(profiles['trains']):,}")
    print(f"Final JSON size: {len(encoded) / 1024:.2f} KB ({len(encoded):,} bytes)")
    print(f"Output: {arguments.output}")


if __name__ == "__main__":
    main()