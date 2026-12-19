import csv

from scripts.build_winter_profiles import (
    build_profiles,
    infer_corridor,
    median_from_counts,
    parse_delay,
    percentile90_from_counts,
    winter_date,
)
from collections import Counter


def write_csv(path, headers, rows):
    with path.open("w", encoding="utf-8", newline="") as csv_file:
        writer = csv.writer(csv_file)
        writer.writerow(headers)
        writer.writerows(rows)


def test_delay_parsing_and_winter_month_filter():
    assert parse_delay(" 12.4 ") == 12
    assert parse_delay("-4") == -4
    assert parse_delay("") is None
    assert parse_delay("not-a-delay") is None
    assert parse_delay("nan") is None
    assert winter_date("2025-12-01") is not None
    assert winter_date("2026-01-31") is not None
    assert winter_date("2026-02-28") is not None
    assert winter_date("2025-03-01") is None
    assert winter_date("invalid") is None


def test_histogram_percentiles_and_corridor_matching():
    counts = Counter({0: 1, 10: 1, 20: 2})

    assert median_from_counts(counts) == 15
    assert percentile90_from_counts(counts) == 20
    assert infer_corridor({"HWH", "PNBE"}) == "DELHI_PATNA_HWH"
    assert infer_corridor({"DHN", "RNC"}) == "JHARKHAND_BELT"
    assert infer_corridor({"XYZ"}) == "DEFAULT_NON_FOG"


def test_build_profiles_streams_winter_rows_and_computes_recovery(tmp_path):
    write_csv(
        tmp_path / "combined_schedule.csv",
        ["station_no", "station_name", "distance_from_origin", "arrival_day", "arrival_time", "departure_day", "departure_time", "train_no"],
        [
            [1, "PNBE", 0, 1, "", 1, "08:00", "12301"],
            [2, "HWH", 100, 1, "12:00", 1, "12:10", "12301"],
        ],
    )
    write_csv(
        tmp_path / "train_details.csv",
        ["train_no", "train_name", "type_code"],
        [["12301", "Test Express", "EXPRESS"]],
    )
    write_csv(
        tmp_path / "combined_delay.csv",
        ["date", "station_no", "station_name", "delay", "train_no"],
        [
            ["2025-01-01", 1, "PNBE", 20, "12301"],
            ["2025-01-01", 2, "HWH", 10, "12301"],
            ["2025-01-02", 1, "PNBE", 10, "12301"],
            ["2025-01-02", 2, "HWH", 15, "12301"],
            ["2025-02-03", 1, "PNBE", "", "12301"],
            ["2025-03-01", 1, "PNBE", 999, "12301"],
        ],
    )

    profiles, processed, skipped = build_profiles(tmp_path)
    train = profiles["trains"]["12301"]

    assert processed == 4
    assert skipped == 1
    assert train["name"] == "Test Express"
    assert train["corridor"] == "DELHI_PATNA_HWH"
    assert train["median_delay_min"] == 12.5
    assert train["p90_delay_min"] == 20
    assert train["winter_samples"] == 4
    assert train["recovery_rate_min_per_100km"] == 10
    assert len(profiles["corridors"]) == 9
    assert "DHN" in profiles["junctions"]