from decision import evaluate_trip


def sample_trip(**changes):
    trip = {
        "trip_id": "test-trip",
        "junction": "New Delhi (NDLS)",
        "nsg_tier": "NSG-1",
        "leg1_train": "12301",
        "leg2_train": "12952",
        "leg1_arr_min": 600,
        "leg2_dep_min": 690,
        "leg1_delay_min": 40,
        "last_ping_age_min": 0,
        "fog_density": "dense",
        "traveler_profile": "solo",
        "remaining_distance_km": 75,
    }
    trip.update(changes)
    return trip


def test_historical_matching_uses_train_delay_and_remaining_distance():
    result = evaluate_trip(sample_trip())
    comparison = result["historical_comparison"]

    assert comparison["matched_bucket_ids"] == ["north-123-medium-near"]
    assert comparison["historical_expected_delay_mins"] == 47
    assert comparison["remaining_distance_pace_delta"] == 7
    assert 0 <= comparison["on_time_probability"] <= 100


def test_stale_feed_uncertainty_reduces_effective_buffer_margin():
    fresh = evaluate_trip(sample_trip(last_ping_age_min=0))
    stale = evaluate_trip(sample_trip(last_ping_age_min=30))

    assert stale["stale_buffer_min"] == 10
    assert stale["effective_buffer"] == fresh["effective_buffer"] + 10
    assert stale["margin_min"] == fresh["margin_min"] - 10


def test_missing_distance_is_reported_and_combines_matching_distance_bands():
    comparison = evaluate_trip(sample_trip(remaining_distance_km=None))["historical_comparison"]

    assert comparison["remaining_distance_km"] is None
    assert comparison["match_basis"] == "train and delay band; distance unavailable"
    assert comparison["matched_bucket_ids"] == [
        "north-123-medium-near",
        "north-123-medium-far",
    ]
    assert "distance is not available" in comparison["comparison_summary"]


def test_platform_history_uses_station_tier_and_luggage_family_profile():
    solo = evaluate_trip(sample_trip())
    family = evaluate_trip(sample_trip(traveler_profile="family_elderly"))

    assert family["platform_history"]["p50_crossing_min"] > solo["platform_history"]["p50_crossing_min"]
    assert family["platform_history"]["p85_crossing_min"] > solo["platform_history"]["p85_crossing_min"]
    assert family["historical_platform_cross_mins"] == {
        "p50": family["platform_history"]["p50_crossing_min"],
        "p85": family["platform_history"]["p85_crossing_min"],
    }
    assert family["effective_buffer"] >= family["platform_history"]["p85_crossing_min"]


def test_reach_probability_is_aligned_with_connection_verdicts():
    cases = (
        (670, "RED", 0, 34),
        (700, "AMBER", 35, 74),
        (730, "GREEN", 75, 100),
    )

    for departure, expected_status, minimum, maximum in cases:
        result = evaluate_trip(sample_trip(leg2_dep_min=departure))

        assert result["status"] == expected_status
        assert minimum <= result["reach_probability_pct"] <= maximum


def test_chart_breakdown_explains_remaining_buffer_and_stale_feed_penalty():
    fresh = evaluate_trip(sample_trip())
    stale = evaluate_trip(sample_trip(last_ping_age_min=30))
    breakdown = stale["chart_breakdown"]

    assert breakdown["stale_buffer_mins"] == 10
    assert breakdown["remaining_buffer"] == stale["margin_min"]
    assert breakdown["remaining_buffer"] == (
        breakdown["layover_mins"]
        - breakdown["predicted_arrival_delay"]
        - breakdown["predicted_cross_mins"]
        - breakdown["occasion_crowd_mins"]
        - breakdown["stale_buffer_mins"]
    )
    assert stale["reach_probability_pct"] < fresh["reach_probability_pct"]


def test_stopped_trip_has_no_live_reach_estimate():
    result = evaluate_trip(sample_trip(active=False, status="STOPPED"))

    assert result["status"] == "STOPPED"
    assert result["reach_probability_pct"] == 0
    assert "ended" in result["action"].lower()