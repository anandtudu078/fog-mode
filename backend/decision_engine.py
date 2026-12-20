from decimal import Decimal
from typing import Any, Mapping

if __package__:
    from .decision import (
        compare_historical_patterns,
        historical_profile_for_trip,
        platform_history_for_trip,
        reach_probability_from_buffer,
    )
else:
    from decision import (
        compare_historical_patterns,
        historical_profile_for_trip,
        platform_history_for_trip,
        reach_probability_from_buffer,
    )


NSG_WALK_MINUTES = {
    "NSG-1": 18,
    "NSG-2": 14,
    "NSG-3": 12,
    "NSG-4+": 8,
}

PROFILE_EXTRA_MINUTES = {
    "solo": 0,
    "heavy_luggage": 6,
    "family_elderly": 12,
}

FOG_EXTRA_MINUTES = {
    "clear": 0,
    "moderate": 4,
    "dense": 8,
}

TRAVELER_TYPE_MULTIPLIERS = {
    "solo": 1.0,
    "luggage": 1.35,
    "family": 1.6,
}


def parse_hhmm(value: Any) -> int:
    """Convert HH:MM to minutes since midnight, or accept an integer."""
    if isinstance(value, (int, float, Decimal)):
        return int(value)
    parts = str(value).strip().split(":")
    return int(parts[0]) * 60 + int(parts[1])


def compute_walk_time(nsg_tier: Any, traveler_profile: Any, fog_density: Any) -> int:
    base = NSG_WALK_MINUTES.get(str(nsg_tier).upper(), 12)
    extra_profile = PROFILE_EXTRA_MINUTES.get(str(traveler_profile).lower(), 0)
    extra_fog = FOG_EXTRA_MINUTES.get(str(fog_density).lower(), 0)
    return base + extra_profile + extra_fog


def compute_stale_buffer(last_ping_age_min: Any) -> int:
    """Add a conservative delay buffer when updates have been silent."""
    age = int(last_ping_age_min)
    if age <= 15:
        return 0
    silent_blocks = (age - 1) // 15
    return min(silent_blocks * 10, 60)


def build_ticket_rules(leg1_delay_min: int, status: str) -> list[str]:
    rules = []
    if status in ("AMBER", "RED"):
        rules.append(
            "Current Booking: Check IRCTC Current Availability (~30 min before departure, post-chart) for confirmed vacant berths."
        )
        rules.append(
            "Unreserved backup: Use UTS General ticket if switching to a local/superfast unreserved coach."
        )
        rules.append(
            "No WL e-ticket boarding: Do NOT board a reserved coach on an unconfirmed Waitlist (WL) e-ticket—it counts as ticketless travel."
        )
    if leg1_delay_min >= 180:
        rules.append(
            "TDR eligible (3+ hrs delay): If you decide not to travel on Leg 1, file a TDR BEFORE the train's actual departure time."
        )
    return rules


def _as_number(value: Any, default: float = 0) -> float:
    if isinstance(value, bool) or value is None:
        return default
    try:
        return float(value)
    except (TypeError, ValueError, OverflowError):
        return default


def _crowd_forecast(crowd: Mapping[str, Any], baseline_walk_min: int) -> str:
    sample_count = int(crowd.get("sample_count", 0))
    if sample_count <= 0:
        return "No history yet"

    counts = {
        "Quiet": int(crowd.get("quiet_count", 0)),
        "Busy": int(crowd.get("busy_count", 0)),
        "Packed": int(crowd.get("packed_count", 0)),
    }
    if any(counts.values()):
        risk_order = {"Quiet": 0, "Busy": 1, "Packed": 2}
        return max(counts, key=lambda level: (counts[level], risk_order[level]))

    observed_walk = _as_number(crowd.get("avg_walk_time_min"))
    if observed_walk <= baseline_walk_min * 1.1:
        return "Quiet"
    if observed_walk <= baseline_walk_min * 1.4:
        return "Busy"
    return "Packed"


def _confidence(hist_samples: int, crowd_samples: int) -> str:
    if min(hist_samples, crowd_samples) >= 10:
        return "High"
    if min(hist_samples, crowd_samples) >= 3:
        return "Moderate"
    return "Low"


def evaluate_trip(
    trip: Mapping[str, Any],
    hist_ctx: Mapping[str, Any] | None = None,
    external_avg_delay: Any = None,
    fog_multiplier: float = 1.0,
) -> dict[str, Any]:
    hist_ctx = hist_ctx or {}
    history = hist_ctx.get("history") or {}
    crowd = hist_ctx.get("crowd") or {}

    leg1_arr = int(trip["leg1_arr_min"])
    leg2_dep = int(trip["leg2_dep_min"])
    if leg2_dep < leg1_arr:
        leg2_dep += 1440

    platform_history = platform_history_for_trip(trip)
    historical_comparison = compare_historical_patterns(trip, platform_history)
    route_profile = historical_profile_for_trip(trip)

    reported_delay = max(0, int(trip.get("leg1_delay_min", 0)))
    ping_age = int(trip.get("last_ping_age_min", 0))
    fog_density = str(trip.get("fog_density", "dense")).lower()
    nsg_tier = str(trip.get("nsg_tier", "NSG-1")).upper()
    profile = str(trip.get("traveler_profile", "solo")).lower()
    traveler_type = str(trip.get("traveler_type", "solo")).strip().lower()
    if traveler_type not in TRAVELER_TYPE_MULTIPLIERS:
        traveler_type = "solo"
    base_transfer_min = route_profile["base_transfer_min"]
    transfer_time_min = int(
        round(
            base_transfer_min * TRAVELER_TYPE_MULTIPLIERS[traveler_type]
        )
    )

    baseline_walk = compute_walk_time(nsg_tier, profile, fog_density)
    predicted_cross_min = max(
        baseline_walk,
        platform_history["p85_crossing_min"],
        route_profile["base_platform_crossing_min"],
        transfer_time_min,
    )
    walk_min = predicted_cross_min
    crowd_samples = int(crowd.get("sample_count", 0))
    learned_walk = crowd.get("avg_walk_time_min")
    if crowd_samples > 0 and learned_walk is not None:
        walk_min = max(walk_min, int(round((baseline_walk + _as_number(learned_walk)) / 2)))

    hist_samples = int(history.get("sample_count", 0))
    hist_avg_delay = history.get("avg_delay_min")
    historical_expected_delay = int(
        historical_comparison["historical_expected_delay_mins"]
    )
    current_delay_min = reported_delay
    remaining_distance = _as_number(trip.get("remaining_distance_km"), 0)
    recovery_credit = (
        route_profile["recovery_rate_min_per_100km"]
        * max(0, remaining_distance)
        / 100
    )
    base_projected_delay = max(0, current_delay_min - recovery_credit)
    risk_multiplier = _as_number(fog_multiplier, 1.0)
    if risk_multiplier < 1.0:
        risk_multiplier = 1.0
    projected_final_delay = round(base_projected_delay * risk_multiplier, 1)

    stale_buffer = compute_stale_buffer(ping_age)
    effective_delay = projected_final_delay + stale_buffer
    required_transfer_min = walk_min + stale_buffer
    margin_min = round(
        (leg2_dep - (leg1_arr + projected_final_delay)) - required_transfer_min,
        1,
    )
    scheduled_transfer_min = leg2_dep - leg1_arr
    effective_buffer = effective_delay + walk_min

    if margin_min >= 25:
        status = "GREEN"
        action = "Safe connection margin. Stay on your primary plan."
    elif margin_min >= 0:
        status = "AMBER"
        action = "Tight transfer window. Ready your backup train option and confirm platform exit early."
    else:
        status = "RED"
        action = "High missed-connection risk. Switch to backup train strategy using legal ticketing rules below."

    stopped = trip.get("active") is False or trip.get("status") == "STOPPED"
    reach_probability_pct = reach_probability_from_buffer(margin_min)
    if stopped:
        status = "STOPPED"
        action = "Monitoring ended. No live reach estimate is available."
        reach_probability_pct = 0

    occasion_crowd_min = max(0, walk_min - predicted_cross_min)
    chart_breakdown = {
        "layover_mins": scheduled_transfer_min,
        "predicted_arrival_delay": projected_final_delay,
        "predicted_cross_mins": predicted_cross_min,
        "occasion_crowd_mins": occasion_crowd_min,
        "stale_buffer_mins": stale_buffer,
        "remaining_buffer": margin_min,
    }

    patchy_note = (
        f"Data silent for {ping_age} min; applied conservative +{stale_buffer} min worst-case buffer."
        if stale_buffer > 0
        else "Live feed fresh (<=15 min)."
    )
    avg_recovered = history.get("avg_recovered_min")
    recovery_outlook = (
        f"Historical feedback reports an average recovery of {round(_as_number(avg_recovered))} min "
        f"across {hist_samples} journey(s)."
        if avg_recovered is not None and hist_samples > 0
        else "No recovery history yet."
    )

    return {
        "status": status,
        "reach_probability_pct": reach_probability_pct,
        "chart_breakdown": chart_breakdown,
        "margin_min": margin_min,
        "walk_time_min": walk_min,
        "stale_buffer_min": stale_buffer,
        "effective_delay_min": effective_delay,
        "current_delay_min": current_delay_min,
        "projected_final_delay": projected_final_delay,
        "recovery_credit_min": round(max(0, current_delay_min - base_projected_delay), 1),
        "required_transfer_min": required_transfer_min,
        "traveler_type": traveler_type,
        "base_transfer_min": base_transfer_min,
        "transfer_time_min": transfer_time_min,
        "effective_margin": margin_min,
        "corridor_used": route_profile["corridor_used"],
        "historical_confidence": route_profile["historical_confidence"],
        "historical_profile_match": route_profile["profile_match"],
        "profile_median_delay_min": route_profile["median_delay_min"],
        "profile_p90_delay_min": route_profile["p90_delay_min"],
        "recovery_rate_min_per_100km": route_profile["recovery_rate_min_per_100km"],
        "effective_buffer": effective_buffer,
        "effective_buffer_breakdown": {
            "scheduled_transfer_min": scheduled_transfer_min,
            "arrival_delay_min": projected_final_delay,
            "stale_uncertainty_min": stale_buffer,
            "platform_crossing_min": walk_min,
        },
        "patchy_data_note": patchy_note,
        "action": action,
        "ticket_rules": build_ticket_rules(max(reported_delay, effective_delay), status),
        "crowd_forecast": _crowd_forecast(crowd, baseline_walk),
        "hist_samples": hist_samples,
        "hist_avg_delay_min": (
            _as_number(hist_avg_delay) if hist_avg_delay is not None else None
        ),
        "recovery_outlook": recovery_outlook,
        "confidence": _confidence(hist_samples, crowd_samples),
        "crowd_samples": crowd_samples,
        "external_avg_delay_min": (
            _as_number(external_avg_delay) if external_avg_delay is not None else None
        ),
        "historical_comparison": historical_comparison,
        "platform_history": platform_history,
        "historical_platform_cross_mins": {
            "p50": platform_history["p50_crossing_min"],
            "p85": platform_history["p85_crossing_min"],
        },
        "historical_expected_delay_mins": historical_expected_delay,
        "remaining_distance_pace_delta": historical_comparison[
            "remaining_distance_pace_delta"
        ],
        "on_time_probability": historical_comparison["on_time_probability"],
        "comparison_summary": historical_comparison["comparison_summary"],
    }
