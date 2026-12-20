import importlib
import io
import json
import sys
import urllib.error
from decimal import Decimal
from types import ModuleType, SimpleNamespace

import pytest

from decision import evaluate_trip, historical_profile_for_trip, load_historical_profiles
import weather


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
        (690, "AMBER", 35, 74),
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


def _lambda_function_for_validation(monkeypatch):
    monkeypatch.setenv("TABLE_NAME", "fog_trips_test")
    if "lambda_function" not in sys.modules:
        boto3_stub = ModuleType("boto3")
        boto3_stub.resource = lambda *_args, **_kwargs: SimpleNamespace(
            Table=lambda *_table_args: object()
        )
        monkeypatch.setitem(sys.modules, "boto3", boto3_stub)
    return importlib.import_module("lambda_function")


def _valid_post_trip_body(**changes):
    body = {
        "alert_email": "Traveler@Example.com",
        "junction": "NDLS",
        "nsg_tier": "NSG-1",
        "leg1_train": "12301",
        "leg2_train": "12952",
        "route_legs": [
            {"from": "HWH", "to": "NDLS", "train_number": "12301"},
            {"from": "NDLS", "to": "PNBE", "train_number": "12952"},
        ],
        "leg1_arr": "10:00",
        "leg2_dep": "11:15",
        "traveler_profile": "solo",
        "traveler_type": "solo",
    }
    body.update(changes)
    return body


@pytest.mark.parametrize("alert_email", [None, "", "invalid-email"])
def test_post_trip_requires_a_valid_email(monkeypatch, alert_email):
    app = _lambda_function_for_validation(monkeypatch)
    body = _valid_post_trip_body()
    if alert_email is None:
        body.pop("alert_email")
    else:
        body["alert_email"] = alert_email
    monkeypatch.setattr(app, "ensure_email_subscription", lambda *_: pytest.fail("must validate before subscribing"))
    monkeypatch.setattr(app, "save_trip", lambda *_: pytest.fail("must validate before saving"))

    result = app.handle_create_trip(body)

    assert result["statusCode"] == 400
    assert "alert_email is required" in json.loads(result["body"])["error"]


def test_post_trip_ignores_legacy_phone_and_stores_only_email_alert_fields(monkeypatch):
    app = _lambda_function_for_validation(monkeypatch)
    saved_trip = {}
    subscriptions = []
    evaluation = {
        "status": "GREEN",
        "margin_min": 30,
        "historical_comparison": {},
        "platform_history": {},
        "reach_probability_pct": 100,
        "chart_breakdown": {},
        "corridor_used": "DELHI_PATNA_HWH",
        "projected_final_delay": 0,
        "historical_confidence": "High",
        "traveler_type": "solo",
        "base_transfer_min": 12,
        "transfer_time_min": 12,
    }
    monkeypatch.setattr(
        app,
        "ensure_email_subscription",
        lambda email, trip_id: subscriptions.append((email, trip_id)) or "pending_confirmation",
    )
    monkeypatch.setattr(app, "load_historical_context", lambda *_: {})
    monkeypatch.setattr(app, "_evaluate_with_weather", lambda *_: (evaluation, {}))
    monkeypatch.setattr(app, "save_trip", lambda trip: saved_trip.update(trip))
    monkeypatch.setattr(app, "_dispatch_and_store_alerts", lambda *_: False)

    result = app.handle_create_trip(
        _valid_post_trip_body(alert_phone="not a valid number", trip_id="email-only-trip")
    )
    response_body = json.loads(result["body"])

    assert result["statusCode"] == 201
    assert subscriptions == [("traveler@example.com", "email-only-trip")]
    assert saved_trip["alert_email"] == "traveler@example.com"
    assert saved_trip["expires_at"] - saved_trip["created_at"] == 86400
    assert not {"alert_phone", "alert_phone_status", "sms_status"} & saved_trip.keys()
    assert response_body["email_confirmation_sent"] is True
    assert response_body["alert_summary"]["email"] == "t***@example.com"
    assert not {"phone", "phone_status", "sms_status"} & response_body["alert_summary"].keys()
    assert not {"alert_phone", "alert_phone_status", "sms_status"} & response_body["trip"].keys()
    assert "alert_email" not in response_body["trip"]


def test_post_trip_rejects_self_loop_station_names_and_codes(monkeypatch):
    app = _lambda_function_for_validation(monkeypatch)

    result = app.handle_create_trip({
        "leg1_train": "12301",
        "leg2_train": "12952",
        "route_legs": [
            {"from": " New Delhi (NDLS) ", "to": "ndls", "train_number": "12301"},
            {"from": "NDLS", "to": "Mumbai (MMCT)", "train_number": "12952"},
        ],
    })

    assert result["statusCode"] == 400
    assert "different stations" in json.loads(result["body"])["error"]


def test_post_trip_rejects_repeated_station_in_route_legs(monkeypatch):
    app = _lambda_function_for_validation(monkeypatch)

    result = app.handle_create_trip({
        "leg1_train": "12301",
        "leg2_train": "12952",
        "route_legs": [
            {"from": "Howrah Junction (HWH)", "to": "New Delhi (NDLS)", "train_number": "12301"},
            {"from": "NDLS", "to": "HWH", "train_number": "12952"},
        ],
    })

    assert result["statusCode"] == 400
    assert "repeats a station" in json.loads(result["body"])["error"]


def test_post_trip_rejects_duplicate_train_numbers_across_route_legs(monkeypatch):
    app = _lambda_function_for_validation(monkeypatch)

    result = app.handle_create_trip({
        "leg1_train": "12301",
        "leg2_train": "12952",
        "route_legs": [
            {"from": "HWH", "to": "NDLS", "train_number": "12301"},
            {"from": "NDLS", "to": "PNBE", "train_number": "12301 — Express"},
        ],
    })

    assert result["statusCode"] == 400
    assert "selected more than once" in json.loads(result["body"])["error"]


def test_lambda_response_serializes_decimal_values_as_valid_json(monkeypatch):
    app = _lambda_function_for_validation(monkeypatch)

    result = app.response(
        200,
        {"integer": Decimal("12"), "fraction": Decimal("1.25"), "invalid": Decimal("NaN")},
    )

    assert json.loads(result["body"]) == {
        "integer": 12,
        "fraction": 1.25,
        "invalid": None,
    }


def test_historical_profile_catalog_has_required_size_and_corridors():
    profiles = load_historical_profiles()

    assert len(profiles["trains"]) >= 30
    for profile in profiles["trains"].values():
        assert {
            "corridor",
            "median_delay_min",
            "p90_delay_min",
            "recovery_rate_min_per_100km",
            "winter_samples",
        } <= profile.keys()
    assert set(profiles["corridors"]) == {
        "DELHI_PATNA_HWH",
        "DELHI_NORTHEAST",
        "DELHI_MALDA_WB",
        "HWH_DEHRADUN",
        "PUNJAB_EAST",
        "RAJASTHAN_DELHI_EAST",
        "DELHI_UP_TRUNK",
        "JHARKHAND_BELT",
        "DEFAULT_NON_FOG",
    }
    assert set(profiles["junctions"]) >= {
        "NDLS", "DLI", "ANVT", "CNB", "PRYJ", "DDU", "PNBE", "HWH", "SDAH", "LKO",
        "GKP", "UMB", "DHN", "RNC", "HTE", "TATA", "BKSC", "JSME", "KQR", "GMO",
    }
    for number in ("12311", "12312", "12321", "12322", "12801", "12802", "12817", "12818", "12301", "12302", "12393", "12394"):
        assert number in profiles["trains"]


def test_profile_lookup_prefers_exact_train_then_infers_corridor_then_defaults():
    exact = historical_profile_for_trip(sample_trip(leg1_train="12301", junction="DHN"))
    corridor = historical_profile_for_trip(sample_trip(leg1_train="00001", junction="Dhanbad (DHN)"))
    fallback = historical_profile_for_trip(sample_trip(leg1_train="00001", junction="XYZ"))

    assert exact["corridor_used"] == load_historical_profiles()["trains"]["12301"]["corridor"]
    assert exact["historical_confidence"] == "High"
    assert (corridor["corridor_used"], corridor["historical_confidence"]) == ("JHARKHAND_BELT", "Medium")
    assert (fallback["corridor_used"], fallback["historical_confidence"]) == ("DEFAULT_NON_FOG", "Low")


def test_projected_delay_and_margin_follow_recovery_profile_formula():
    trip = sample_trip(leg1_delay_min=40, remaining_distance_km=75)
    result = evaluate_trip(trip)
    expected_current_delay = 40
    recovery_rate = historical_profile_for_trip(trip)["recovery_rate_min_per_100km"]
    expected_projected_delay = max(
        0,
        expected_current_delay - recovery_rate * 75 / 100,
    )
    expected_margin = (
        trip["leg2_dep_min"]
        - (trip["leg1_arr_min"] + expected_projected_delay)
        - result["required_transfer_min"]
    )

    assert result["current_delay_min"] == expected_current_delay
    assert result["projected_final_delay"] == expected_projected_delay
    assert result["recovery_credit_min"] == expected_current_delay - expected_projected_delay
    assert result["margin_min"] == expected_margin
    assert result["effective_margin"] == expected_margin


def test_unknown_train_uses_junction_platform_baseline():
    result = evaluate_trip(sample_trip(
        leg1_train="00001",
        junction="Howrah (HWH)",
        nsg_tier="NSG-4+",
        fog_density="clear",
    ))

    assert result["corridor_used"] == "DELHI_PATNA_HWH"
    assert result["chart_breakdown"]["predicted_cross_mins"] >= 24


def test_traveler_type_scales_junction_transfer_time():
    estimates = [
        evaluate_trip(sample_trip(junction="ZZZ", traveler_type=traveler_type))
        for traveler_type in ("solo", "luggage", "family")
    ]

    assert [estimate["traveler_type"] for estimate in estimates] == [
        "solo", "luggage", "family"
    ]
    assert [estimate["transfer_time_min"] for estimate in estimates] == [12, 16, 19]
    assert estimates[0]["transfer_time_min"] < estimates[1]["transfer_time_min"]
    assert estimates[1]["transfer_time_min"] < estimates[2]["transfer_time_min"]


def test_family_transfer_time_can_turn_green_connection_amber(monkeypatch):
    monkeypatch.setattr(
        "decision_engine.platform_history_for_trip",
        lambda trip: {
            "station_code": "ZZZ",
            "nsg_tier": "NSG-4+",
            "luggage_or_family": False,
            "p50_crossing_min": 0,
            "p85_crossing_min": 0,
            "sample_count": 0,
            "source": "test",
        },
    )
    common = {
        "junction": "ZZZ",
        "nsg_tier": "NSG-4+",
        "leg1_arr_min": 600,
        "leg2_dep_min": 643,
        "leg1_delay_min": 0,
        "fog_density": "clear",
        "traveler_profile": "solo",
    }

    solo = evaluate_trip(sample_trip(**common, traveler_type="solo"))
    family = evaluate_trip(sample_trip(**common, traveler_type="family"))

    assert solo["status"] == "GREEN"
    assert family["status"] == "AMBER"
    assert family["margin_min"] < solo["margin_min"]


def test_weather_multiplier_increases_delay_risk_without_changing_transfer_time():
    clear = evaluate_trip(sample_trip(), fog_multiplier=1.0)
    dense = evaluate_trip(sample_trip(), fog_multiplier=1.30)

    assert dense["projected_final_delay"] > clear["projected_final_delay"]
    assert dense["margin_min"] < clear["margin_min"]
    assert dense["transfer_time_min"] == clear["transfer_time_min"]


def _open_meteo_payload(visibility, weather_code=0):
    current_time = "2026-12-20T13:00"
    return {
        "current": {
            "time": current_time,
            "temperature_2m": 18.4,
            "weather_code": weather_code,
            "cloud_cover": 20,
        },
        "hourly": {
            "time": ["2026-12-20T12:00", current_time, "2026-12-20T14:00"],
            "visibility": [6200, visibility, 6500],
        },
    }


class _WeatherResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        self.close()


@pytest.mark.parametrize(
    ("visibility", "weather_code", "fog_level", "multiplier"),
    [
        (150, 0, "FOG_DENSE", 1.30),
        (6200, 45, "FOG_DENSE", 1.30),
        (6200, 48, "FOG_DENSE", 1.30),
        (650, 0, "FOG_MODERATE", 1.15),
        (6200, 0, "CLEAR", 1.00),
    ],
)
def test_junction_weather_classifies_visibility_and_wmo_codes(
    monkeypatch, visibility, weather_code, fog_level, multiplier
):
    weather._WEATHER_CACHE.clear()
    monkeypatch.setattr(weather, "_current_ist_hour", lambda: "2026-12-20T13:00+05:30")
    payload = _open_meteo_payload(visibility, weather_code)
    monkeypatch.setattr(
        weather.urllib.request,
        "urlopen",
        lambda _request, timeout: _WeatherResponse(json.dumps(payload).encode("utf-8")),
    )

    result = weather.fetch_junction_weather("New Delhi (NDLS)")

    assert result["fog_level"] == fog_level
    assert result["fog_multiplier"] == multiplier
    assert result["visibility_m"] == visibility
    assert result["temperature_c"] == 18.4
    assert result["cloud_cover_pct"] == 20


def test_junction_weather_cache_avoids_redundant_hourly_requests(monkeypatch):
    weather._WEATHER_CACHE.clear()
    monkeypatch.setattr(weather, "_current_ist_hour", lambda: "2026-12-20T13:00+05:30")
    calls = []
    current_time = [100.0]
    monkeypatch.setattr(weather.time, "monotonic", lambda: current_time[0])

    def fake_urlopen(request, timeout):
        calls.append((request, timeout))
        return _WeatherResponse(json.dumps(_open_meteo_payload(6200)).encode("utf-8"))

    monkeypatch.setattr(weather.urllib.request, "urlopen", fake_urlopen)

    first = weather.fetch_junction_weather("HWH")
    second = weather.fetch_junction_weather("HWH")

    assert first == second
    assert len(calls) == 1
    assert calls[0][1] == 4
    assert "api.open-meteo.com/v1/forecast" in calls[0][0].full_url
    assert "timezone=Asia%2FKolkata" in calls[0][0].full_url
    assert weather._WEATHER_CACHE_TTL_SECONDS == 1800

    current_time[0] += 1801
    weather.fetch_junction_weather("HWH")
    assert len(calls) == 2


@pytest.mark.parametrize(
    "failure",
    [TimeoutError("weather timeout"), urllib.error.URLError("weather unavailable")],
)
def test_junction_weather_timeout_and_network_errors_fall_back_to_unknown(monkeypatch, failure):
    weather._WEATHER_CACHE.clear()
    monkeypatch.setattr(weather, "_current_ist_hour", lambda: "2026-12-20T13:00+05:30")

    def fail_urlopen(_request, timeout):
        raise failure

    monkeypatch.setattr(weather.urllib.request, "urlopen", fail_urlopen)

    result = weather.fetch_junction_weather("PNBE")

    assert result == weather._UNKNOWN_WEATHER


def test_junction_weather_malformed_json_and_unknown_station_fall_back(monkeypatch):
    weather._WEATHER_CACHE.clear()
    monkeypatch.setattr(weather, "_current_ist_hour", lambda: "2026-12-20T13:00+05:30")
    monkeypatch.setattr(
        weather.urllib.request,
        "urlopen",
        lambda _request, timeout: _WeatherResponse(b"not-json"),
    )

    assert weather.fetch_junction_weather("CNB") == weather._UNKNOWN_WEATHER
    assert weather.fetch_junction_weather("UNMAPPED") == weather._UNKNOWN_WEATHER