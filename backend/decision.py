import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Any, Mapping


@lru_cache(maxsize=1)
def load_history_priors() -> dict[str, Any]:
    with Path(__file__).with_name("history_priors.json").open(encoding="utf-8") as priors_file:
        return json.load(priors_file)


@lru_cache(maxsize=1)
def load_historical_profiles() -> dict[str, Any]:
    with Path(__file__).with_name("historical_profiles.json").open(encoding="utf-8") as profiles_file:
        return json.load(profiles_file)


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return parsed if parsed == parsed and abs(parsed) != float("inf") else None


def _normalize(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(value or "").lower())


def _station_code(value: Any) -> str:
    station = str(value or "").strip()
    match = re.search(r"\(([A-Za-z0-9]+)\)\s*$", station)
    return (match.group(1) if match else station).strip().upper()


def _trip_station_codes(trip: Mapping[str, Any]) -> list[str]:
    fields = (
        "junction", "from", "to", "origin", "destination", "source",
        "leg1_from", "leg1_to", "leg2_from", "leg2_to",
    )
    return list(dict.fromkeys(
        code
        for field in fields
        if (code := _station_code(trip.get(field)))
    ))


def _infer_profile_corridor(
    trip: Mapping[str, Any], profiles: Mapping[str, Any]
) -> str | None:
    corridors = profiles.get("corridors", {})
    station_codes = _trip_station_codes(trip)

    for station in station_codes:
        for corridor, profile in corridors.items():
            if station in {str(code).upper() for code in profile.get("station_codes", [])}:
                return str(corridor)

    requested_corridor = _normalize(trip.get("corridor"))
    for corridor in corridors:
        if _normalize(corridor) == requested_corridor and corridor != "DEFAULT_NON_FOG":
            return str(corridor)
    return None


def historical_profile_for_trip(trip: Mapping[str, Any]) -> dict[str, Any]:
    """Resolve exact train profile, then a station-derived corridor, then fallback."""
    profiles = load_historical_profiles()
    trains = profiles.get("trains", {})
    corridors = profiles.get("corridors", {})
    train_number_match = re.search(r"(?<!\d)(\d{4,5})(?!\d)", str(trip.get("leg1_train", "")))
    train_number = train_number_match.group(1) if train_number_match else ""
    exact_profile = trains.get(train_number)

    if exact_profile:
        selected = exact_profile
        match_type = "train"
        confidence = "High"
    else:
        inferred_corridor = _infer_profile_corridor(trip, profiles)
        if inferred_corridor and inferred_corridor in corridors:
            selected = corridors[inferred_corridor]
            match_type = "corridor"
            confidence = "Medium"
        else:
            inferred_corridor = "DEFAULT_NON_FOG"
            selected = corridors[inferred_corridor]
            match_type = "default"
            confidence = "Low"

    junction = _station_code(trip.get("junction"))
    junction_profile = profiles.get("junctions", {}).get(junction, {})
    base_transfer_min = int(
        junction_profile.get("base_platform_crossing_min", 12)
    )
    return {
        "corridor_used": str(selected.get("corridor") or inferred_corridor),
        "historical_confidence": confidence,
        "profile_match": match_type,
        "median_delay_min": float(selected.get("median_delay_min", 0)),
        "p90_delay_min": float(selected.get("p90_delay_min", 0)),
        "recovery_rate_min_per_100km": float(
            selected.get("recovery_rate_min_per_100km", 0)
        ),
        "base_transfer_min": base_transfer_min,
        "base_platform_crossing_min": int(
            junction_profile.get("base_platform_crossing_min", 18)
        ),
    }


def _interval_gap(value: float, interval: Any) -> float:
    if not isinstance(interval, list) or len(interval) != 2:
        return 0
    lower = _number(interval[0])
    upper = _number(interval[1])
    if lower is None or upper is None:
        return 0
    return max(lower - value, value - upper, 0)


def platform_history_for_trip(trip: Mapping[str, Any]) -> dict[str, Any]:
    priors = load_history_priors()
    station = _station_code(trip.get("junction"))
    tier = str(trip.get("nsg_tier", "NSG-1")).upper()
    profile = str(trip.get("traveler_profile", "solo")).lower()
    luggage_or_family = profile in ("heavy_luggage", "family_elderly")
    candidates = [
        entry
        for entry in priors.get("platform_profiles", [])
        if bool(entry.get("luggage_or_family")) == luggage_or_family
        and str(entry.get("nsg_tier", "")).upper() in (tier, "*")
        and str(entry.get("station_code", "")).upper() in (station, "*")
    ]
    candidates.sort(
        key=lambda entry: (
            str(entry.get("station_code", "*")).upper() == station,
            str(entry.get("nsg_tier", "*")).upper() == tier,
            int(entry.get("sample_count", 0)),
        ),
        reverse=True,
    )
    selected = candidates[0] if candidates else {
        "station_code": "*",
        "nsg_tier": "*",
        "p50_crossing_min": 18,
        "p85_crossing_min": 30,
        "sample_count": 0,
    }
    return {
        "station_code": station,
        "nsg_tier": tier,
        "luggage_or_family": luggage_or_family,
        "p50_crossing_min": int(selected.get("p50_crossing_min", 18)),
        "p85_crossing_min": int(selected.get("p85_crossing_min", 30)),
        "sample_count": int(selected.get("sample_count", 0)),
        "source": "curated_winter_fog_prior",
    }


def _train_specificity(train: str, bucket: Mapping[str, Any]) -> int:
    prefixes = bucket.get("train_prefixes") or ["*"]
    matches = [
        len(str(prefix))
        for prefix in prefixes
        if str(prefix) == "*" or train.startswith(_normalize(prefix))
    ]
    return max(matches, default=-1)


def _corridor_matches(corridor: str, bucket: Mapping[str, Any]) -> bool:
    corridors = bucket.get("corridors") or ["*"]
    if not corridor:
        return True
    normalized_corridor = _normalize(corridor)
    return any(
        str(value) == "*" or _normalize(value) == normalized_corridor
        for value in corridors
    )


def _weighted_quantile(buckets: list[Mapping[str, Any]], key: str) -> int:
    total_weight = sum(max(1, int(bucket.get("sample_count", 1))) for bucket in buckets)
    weighted_value = sum(
        _number(bucket.get(key)) * max(1, int(bucket.get("sample_count", 1)))
        for bucket in buckets
        if _number(bucket.get(key)) is not None
    )
    return int(round(weighted_value / total_weight)) if total_weight else 0


def _on_time_probability(allowance_min: float, p50: int, p85: int, p90: int) -> int:
    if allowance_min <= 0:
        return 0
    if allowance_min <= p50:
        probability = 50 * allowance_min / max(p50, 1)
    elif allowance_min <= p85:
        probability = 50 + 35 * (allowance_min - p50) / max(p85 - p50, 1)
    elif allowance_min <= p90:
        probability = 85 + 5 * (allowance_min - p85) / max(p90 - p85, 1)
    else:
        probability = 90 + 9 * min(1, (allowance_min - p90) / max(p90, 1))
    return max(0, min(99, int(round(probability))))


def reach_probability_from_buffer(remaining_buffer: Any) -> int:
    """Map remaining transfer minutes to a deterministic, verdict-aligned estimate."""
    buffer_min = _number(remaining_buffer)
    if buffer_min is None:
        buffer_min = 0

    if buffer_min < 0:
        return max(0, min(34, int(35 + buffer_min)))
    if buffer_min < 25:
        return min(74, 35 + int(round(39 * buffer_min / 24)))
    return min(100, 75 + int(round(25 * min(1, (buffer_min - 25) / 100))))


def compare_historical_patterns(
    trip: Mapping[str, Any],
    platform_history: Mapping[str, Any],
) -> dict[str, Any]:
    priors = load_history_priors()
    train = _normalize(trip.get("leg1_train"))
    corridor = str(trip.get("corridor", "")).strip()
    reported_delay = max(0, int(_number(trip.get("leg1_delay_min", 0)) or 0))
    remaining_distance = _number(trip.get("remaining_distance_km"))
    buckets = priors.get("arrival_buckets", [])
    candidates: list[tuple[tuple[float, ...], Mapping[str, Any]]] = []

    for bucket in buckets:
        specificity = _train_specificity(train, bucket)
        if specificity < 0 or not _corridor_matches(corridor, bucket):
            continue
        delay_gap = _interval_gap(reported_delay, bucket.get("delay_band_min"))
        corridor_specificity = int(
            bool(corridor)
            and any(
                str(value) != "*" and _normalize(value) == _normalize(corridor)
                for value in (bucket.get("corridors") or [])
            )
        )
        distance_gap = (
            _interval_gap(remaining_distance, bucket.get("remaining_distance_km"))
            if remaining_distance is not None
            else 0
        )
        candidates.append(((-specificity, -corridor_specificity, delay_gap, distance_gap), bucket))

    if not candidates:
        raise ValueError("Historical prior catalog has no general arrival bucket.")

    best_train_and_delay = min((score[0], score[1], score[2]) for score, _ in candidates)
    candidates = [
        (score, bucket)
        for score, bucket in candidates
        if score[:3] == best_train_and_delay
    ]
    if remaining_distance is not None:
        nearest_distance_gap = min(score[3] for score, _ in candidates)
        candidates = [
            (score, bucket)
            for score, bucket in candidates
            if score[3] == nearest_distance_gap
        ]

    matched_buckets = [bucket for _, bucket in candidates]
    p50 = _weighted_quantile(matched_buckets, "p50_arrival_delta_min")
    p85 = _weighted_quantile(matched_buckets, "p85_arrival_delta_min")
    p90 = _weighted_quantile(matched_buckets, "p90_arrival_delta_min")
    sample_count = sum(int(bucket.get("sample_count", 0)) for bucket in matched_buckets)
    expected_delay = max(0, p50)
    pace_delta = expected_delay - reported_delay

    arrival_minutes = int(trip.get("leg1_arr_min", 0))
    departure_minutes = int(trip.get("leg2_dep_min", 0))
    if departure_minutes < arrival_minutes:
        departure_minutes += 1440
    stale_age = max(0, int(_number(trip.get("last_ping_age_min", 0)) or 0))
    stale_uncertainty = min(((stale_age - 1) // 15) * 10, 60) if stale_age > 15 else 0
    connection_window = departure_minutes - arrival_minutes
    arrival_allowance = (
        connection_window
        - int(platform_history.get("p85_crossing_min", 0))
        - stale_uncertainty
    )
    probability = _on_time_probability(arrival_allowance, p50, p85, p90)

    matched_ids = [str(bucket.get("bucket_id", "unnamed")) for bucket in matched_buckets]
    pace_patterns = list(dict.fromkeys(
        str(bucket["pace_pattern"])
        for bucket in matched_buckets
        if bucket.get("pace_pattern")
    ))
    pace_context = " ".join(pace_patterns)
    if remaining_distance is None:
        distance_note = "Remaining distance is not available; matching priors are combined across distance bands."
        match_basis = "train and delay band; distance unavailable"
    else:
        distance_note = f"The closest distance band is selected for {round(remaining_distance)} km remaining."
        match_basis = "train, delay band, and remaining distance"
    pace_text = f"{pace_delta:+d} min versus the current reported delay"
    summary = (
        f"Curated winter-fog comparison: expected arrival delay {expected_delay} min "
        f"(p85 {p85}, p90 {p90}); remaining-run pace is {pace_text}. "
        f"Estimated connection probability: {probability}%. {distance_note} "
        f"Pace pattern: {pace_context}."
    )

    return {
        "matched_bucket_ids": matched_ids,
        "match_basis": match_basis,
        "remaining_distance_km": remaining_distance,
        "historical_expected_delay_mins": expected_delay,
        "remaining_distance_pace_delta": pace_delta,
        "p50_arrival_delta_min": p50,
        "p85_arrival_delta_min": p85,
        "p90_arrival_delta_min": p90,
        "sample_count": sample_count,
        "pace_patterns": pace_patterns,
        "on_time_probability": probability,
        "comparison_summary": summary,
        "source": "curated_winter_fog_prior",
    }


def evaluate_trip(*args: Any, **kwargs: Any) -> dict[str, Any]:
    """Compatibility entry point for callers that import evaluation from this module."""
    if __package__:
        from .decision_engine import evaluate_trip as evaluate
    else:
        from decision_engine import evaluate_trip as evaluate

    return evaluate(*args, **kwargs)