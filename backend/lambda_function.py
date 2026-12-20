import json
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import parse_qs, quote

if __package__:
    from .alerts import (
        dispatch_transition_alerts,
        ensure_email_subscription,
        mask_email,
        normalize_email,
    )
    from .decision_engine import evaluate_trip, parse_hhmm
    from .rail_client import (
        fetch_railradar_avg_delay,
        fetch_railradar_delay,
        fetch_railradar_progress,
        fetch_railradar_trains_between,
    )
    from .repository import (
        get_trip,
        load_historical_context,
        record_feedback,
        save_trip,
        scan_all_trips,
        stop_trip,
        update_alert_state,
        update_trip_status,
    )
    from .route_validation import validate_route
    from .weather import fetch_junction_weather
else:
    from alerts import (
        dispatch_transition_alerts,
        ensure_email_subscription,
        mask_email,
        normalize_email,
    )
    from decision_engine import evaluate_trip, parse_hhmm
    from rail_client import (
        fetch_railradar_avg_delay,
        fetch_railradar_delay,
        fetch_railradar_progress,
        fetch_railradar_trains_between,
    )
    from repository import (
        get_trip,
        load_historical_context,
        record_feedback,
        save_trip,
        scan_all_trips,
        stop_trip,
        update_alert_state,
        update_trip_status,
    )
    from route_validation import validate_route
    from weather import fetch_junction_weather


CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
}
_REQUEST_ID: str | None = None


class DecimalEncoder(json.JSONEncoder):
    def default(self, o: Any) -> Any:
        if isinstance(o, Decimal):
            if not o.is_finite():
                return None
            return int(o) if o == o.to_integral_value() else float(o)
        return super().default(o)


def response(status_code: int, body: Any) -> dict[str, Any]:
    if isinstance(body, dict) and _REQUEST_ID:
        body = {**body, "request_id": _REQUEST_ID}
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body, cls=DecimalEncoder),
    }


def _historical_fields(evaluation: dict[str, Any]) -> dict[str, Any]:
    return {
        "historical_comparison": evaluation["historical_comparison"],
        "platform_history": evaluation["platform_history"],
        "reach_probability_pct": evaluation["reach_probability_pct"],
        "chart_breakdown": evaluation["chart_breakdown"],
        "corridor_used": evaluation["corridor_used"],
        "projected_final_delay": evaluation["projected_final_delay"],
        "historical_confidence": evaluation["historical_confidence"],
        "traveler_type": evaluation["traveler_type"],
        "base_transfer_min": evaluation["base_transfer_min"],
        "transfer_time_min": evaluation["transfer_time_min"],
    }


def _evaluate_with_weather(
    trip: dict[str, Any],
    hist_ctx: dict[str, Any] | None = None,
    external_avg_delay: Any = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    weather = fetch_junction_weather(trip.get("junction", ""))
    evaluation = evaluate_trip(
        trip,
        hist_ctx,
        external_avg_delay,
        fog_multiplier=weather["fog_multiplier"],
    )
    return evaluation, weather


def _optional_nonnegative_number(value: Any) -> Decimal | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError, OverflowError):
        return None
    if not parsed.is_finite() or parsed < 0:
        return None
    return parsed


def _nonnegative_integer(value: Any, field: str, default: Any = None) -> int:
    if value is None and default is not None:
        value = default
    if isinstance(value, bool) or value is None:
        raise ValueError(f"{field} must be a non-negative whole number.")
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError, OverflowError) as error:
        raise ValueError(f"{field} must be a non-negative whole number.") from error
    if not parsed.is_finite() or parsed < 0 or parsed != parsed.to_integral_value():
        raise ValueError(f"{field} must be a non-negative whole number.")
    return int(parsed)


def _schedule_minute(value: Any, field: str) -> int:
    if isinstance(value, str):
        match = re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d)", value.strip())
        if match:
            return parse_hhmm(value.strip())
        raise ValueError(f"{field} must be a valid 24-hour time in HH:MM format.")
    try:
        minutes = _nonnegative_integer(value, field)
    except ValueError as error:
        raise ValueError(f"{field} must be a valid 24-hour time in HH:MM format.") from error
    if minutes >= 1440:
        raise ValueError(f"{field} must be a valid 24-hour time in HH:MM format.")
    return minutes


def _trip_identifier(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    trip_id = value.strip()
    return trip_id or None


def _contact_fields(
    body: dict[str, Any],
) -> tuple[str | None, str | None]:
    email = normalize_email(body.get("alert_email"))
    if not email:
        return None, "alert_email is required and must be a valid email address."
    return email, None


def _alert_summary(trip: dict[str, Any]) -> dict[str, Any]:
    return {
        "email": mask_email(trip.get("alert_email")),
        "email_status": trip.get("alert_email_status", "not_configured"),
        "email_subscription_status": trip.get(
            "alert_email_subscription_status", "not_configured"
        ),
    }


def _public_trip(trip: dict[str, Any]) -> dict[str, Any]:
    public = dict(trip)
    public.pop("alert_email", None)
    public.pop("alert_phone", None)
    return public


def _rescue_url(trip_id: str) -> str:
    return f"/trip/{quote(trip_id, safe='')}"


def _india_today() -> str:
    india_now = datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)
    return india_now.date().isoformat()


def _event_query_parameters(event: dict[str, Any]) -> dict[str, Any]:
    parameters = event.get("queryStringParameters")
    result = dict(parameters) if isinstance(parameters, dict) else {}
    raw_query = event.get("rawQueryString")
    if isinstance(raw_query, str) and raw_query:
        for key, values in parse_qs(raw_query, keep_blank_values=True).items():
            if (key not in result or result[key] is None) and values:
                result[key] = values[0]
    return result


def handle_trains_between(query_params: dict[str, Any] | None) -> dict[str, Any]:
    query = query_params or {}
    from_code = str(query.get("from", "")).strip().upper()
    to_code = str(query.get("to", "")).strip().upper()
    station_code_pattern = re.compile(r"^[A-Z0-9]{2,6}$")
    if not station_code_pattern.fullmatch(from_code) or not station_code_pattern.fullmatch(to_code):
        return response(400, {"error": "from and to must be valid station codes (2–6 letters or digits)."})
    if from_code == to_code:
        return response(400, {"error": "from and to must be different stations."})

    requested_date = str(query.get("date", "")).strip() or _india_today()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", requested_date):
        return response(400, {"error": "date must use YYYY-MM-DD format."})
    try:
        datetime.strptime(requested_date, "%Y-%m-%d")
    except ValueError:
        return response(400, {"error": "date must be a valid calendar date in YYYY-MM-DD format."})

    result = fetch_railradar_trains_between(from_code, to_code, requested_date)
    return response(
        200,
        {
            "from": from_code,
            "to": to_code,
            "date": requested_date,
            **result,
        },
    )


def _dispatch_and_store_alerts(
    trip_id: str,
    old_state: str,
    new_state: str,
    trip: dict[str, Any],
    eval_result: dict[str, Any],
) -> bool:
    outcome = dispatch_transition_alerts(
        trip_id, old_state, new_state, trip, eval_result
    )
    trip["last_alert_state"] = new_state
    trip["alert_email_status"] = outcome["email_status"]
    trip["alert_email_subscription_status"] = outcome[
        "email_subscription_status"
    ]
    update_alert_state(
        trip_id,
        new_state,
        trip["alert_email_status"],
        trip["alert_email_subscription_status"],
    )
    return bool(outcome["sns_alert_sent"])


def handle_create_trip(body: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(body, dict):
        return response(400, {"error": "Request body must be a JSON object."})

    route_error = validate_route(body)
    if route_error:
        return response(400, {"error": route_error})

    alert_email, contact_error = _contact_fields(body)
    if contact_error:
        return response(400, {"error": contact_error})

    traveler_type = str(body.get("traveler_type", "solo")).strip().lower()
    if traveler_type not in ("solo", "luggage", "family"):
        return response(400, {"error": "traveler_type must be solo, luggage, or family."})
    traveler_profile = str(body.get("traveler_profile", "solo")).strip().lower()
    if traveler_profile not in ("solo", "heavy_luggage", "family_elderly"):
        return response(
            400,
            {"error": "traveler_profile must be solo, heavy_luggage, or family_elderly."},
        )

    try:
        leg1_arr_min = _schedule_minute(body.get("leg1_arr", "10:00"), "leg1_arr")
        leg2_dep_min = _schedule_minute(body.get("leg2_dep", "11:15"), "leg2_dep")
        leg1_delay_min = _nonnegative_integer(
            body.get("leg1_delay_min", 0), "leg1_delay_min"
        )
        last_ping_age_min = _nonnegative_integer(
            body.get("last_ping_age_min", 0), "last_ping_age_min"
        )
    except ValueError as error:
        return response(400, {"error": str(error)})

    now = int(time.time())
    trip_id = str(body.get("trip_id") or uuid.uuid4())
    email_subscription_status = (
        ensure_email_subscription(alert_email, trip_id)
        if alert_email
        else "not_configured"
    )
    trip = {
        "trip_id": trip_id,
        "junction": str(body.get("junction", "NDLS")),
        "nsg_tier": str(body.get("nsg_tier", "NSG-1")).upper(),
        "leg1_train": str(body.get("leg1_train", "12301")),
        "leg2_train": str(body.get("leg2_train", "12952")),
        "leg1_arr_min": leg1_arr_min,
        "leg2_dep_min": leg2_dep_min,
        "leg1_delay_min": leg1_delay_min,
        "last_ping_age_min": last_ping_age_min,
        "fog_density": str(body.get("fog_density", "dense")).lower(),
        "traveler_profile": traveler_profile,
        "traveler_type": traveler_type,
        "active": True,
        "created_at": now,
        "expires_at": now + 86400,
        "last_alert_state": "NEW",
        "alert_email_status": "not_sent" if alert_email else "not_configured",
        "alert_email_subscription_status": email_subscription_status,
    }
    if alert_email:
        trip["alert_email"] = alert_email
    corridor = str(body.get("corridor", "")).strip()
    remaining_distance = _optional_nonnegative_number(body.get("remaining_distance_km"))
    if corridor:
        trip["corridor"] = corridor
    if remaining_distance is not None:
        trip["remaining_distance_km"] = remaining_distance
    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    eval_result, weather = _evaluate_with_weather(trip, hist_ctx)
    trip["status"] = eval_result["status"]
    trip["margin_min"] = eval_result["margin_min"]

    save_trip(trip)
    alert_sent = _dispatch_and_store_alerts(
        trip_id, "NEW", eval_result["status"], trip, eval_result
    )
    return response(
        201,
        {
            "trip_id": trip_id,
            "trip": _public_trip(trip),
            "evaluation": eval_result,
            "weather": weather,
            "sns_alert_sent": alert_sent,
            "email_confirmation_sent": email_subscription_status
            in {"pending_confirmation", "subscribed"},
            "alert_summary": _alert_summary(trip),
            "rescue_url": _rescue_url(trip_id),
            **_historical_fields(eval_result),
        },
    )


def handle_stop_trip(body: dict[str, Any]) -> dict[str, Any]:
    normalized_trip_id = _trip_identifier(body.get("trip_id"))
    if not normalized_trip_id:
        return response(400, {"error": "Missing trip_id in request body."})

    trip = get_trip(normalized_trip_id)
    if not trip:
        return response(404, {"error": f"Trip {normalized_trip_id} not found."})

    stop_trip(normalized_trip_id)
    trip["active"] = False
    trip["status"] = "STOPPED"
    trip["last_alert_state"] = "STOPPED"
    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    eval_result = evaluate_trip(trip, hist_ctx)
    trip["margin_min"] = eval_result["margin_min"]
    return response(
        200,
        {
            "trip_id": normalized_trip_id,
            "trip": _public_trip(trip),
            "status": "STOPPED",
            "active": False,
            "evaluation": eval_result,
            "sns_alert_sent": False,
            "alert_summary": _alert_summary(trip),
            "rescue_url": _rescue_url(normalized_trip_id),
            **_historical_fields(eval_result),
        },
    )


def handle_get_status(query_params: dict[str, Any] | None) -> dict[str, Any]:
    query_params = query_params or {}
    trip_id = _trip_identifier(query_params.get("trip_id"))
    if not trip_id:
        return response(400, {"error": "Missing trip_id query parameter."})

    trip = get_trip(trip_id)
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})
    trip.setdefault("traveler_type", "solo")

    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    data_source = "dynamodb_stored"
    external_avg_delay = None
    stopped = trip.get("active") is False or trip.get("status") == "STOPPED"
    old_state = str(
        trip.get("last_alert_state") or trip.get("status", "GREEN")
    )
    live_delay = None
    remaining_distance = None

    if query_params.get("live") == "1" and not stopped:
        live_delay, data_source = fetch_railradar_delay(trip["leg1_train"])
        external_avg_delay = fetch_railradar_avg_delay(
            trip["leg1_train"], trip["junction"]
        )
        progress = (
            fetch_railradar_progress(trip["leg1_train"])
            if data_source == "railradar_live"
            else {"remaining_distance_km": None}
        )
        remaining_distance = progress.get("remaining_distance_km")
        if remaining_distance is not None:
            trip["remaining_distance_km"] = remaining_distance
        if live_delay is not None:
            trip["leg1_delay_min"] = live_delay
            trip["last_ping_age_min"] = 0
    eval_result, weather = _evaluate_with_weather(trip, hist_ctx, external_avg_delay)
    trip["status"] = eval_result["status"]
    trip["margin_min"] = eval_result["margin_min"]
    alert_sent = False
    if not stopped:
        update_trip_status(
            trip_id,
            eval_result["status"],
            eval_result["margin_min"],
            leg1_delay_min=live_delay,
            last_ping_age_min=0 if live_delay is not None else None,
            remaining_distance_km=remaining_distance,
        )
        alert_sent = _dispatch_and_store_alerts(
            str(trip_id),
            old_state,
            eval_result["status"],
            trip,
            eval_result,
        )

    return response(
        200,
        {
            "trip_id": trip_id,
            "trip": _public_trip(trip),
            "evaluation": eval_result,
            "weather": weather,
            "data_source": data_source,
            "sns_alert_sent": alert_sent,
            "alert_summary": _alert_summary(trip),
            "rescue_url": _rescue_url(trip_id),
            **_historical_fields(eval_result),
        },
    )


def handle_simulate_delay(body: dict[str, Any]) -> dict[str, Any]:
    trip_id = _trip_identifier(body.get("trip_id"))
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})

    trip = get_trip(trip_id)
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})

    old_status = str(trip.get("status", "GREEN"))
    old_alert_state = str(trip.get("last_alert_state") or old_status)
    try:
        new_delay = _nonnegative_integer(
            body.get("leg1_delay_min"),
            "leg1_delay_min",
            trip.get("leg1_delay_min", 0),
        )
        new_ping_age = _nonnegative_integer(
            body.get("last_ping_age_min"),
            "last_ping_age_min",
            trip.get("last_ping_age_min", 0),
        )
    except ValueError as error:
        return response(400, {"error": str(error)})

    new_fog = str(body.get("fog_density", trip.get("fog_density", "dense"))).lower()
    new_profile = str(
        body.get("traveler_profile", trip.get("traveler_profile", "solo"))
    ).lower()
    if new_profile not in ("solo", "heavy_luggage", "family_elderly"):
        return response(400, {"error": "traveler_profile must be solo, heavy_luggage, or family_elderly."})
    new_traveler_type = str(
        body.get("traveler_type", trip.get("traveler_type", "solo"))
    ).strip().lower()
    if new_traveler_type not in ("solo", "luggage", "family"):
        return response(400, {"error": "traveler_type must be solo, luggage, or family."})
    trip["leg1_delay_min"] = new_delay
    trip["last_ping_age_min"] = new_ping_age
    trip["fog_density"] = new_fog
    trip["traveler_profile"] = new_profile
    trip["traveler_type"] = new_traveler_type

    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    eval_result, weather = _evaluate_with_weather(trip, hist_ctx)
    new_status = eval_result["status"]
    update_trip_status(
        trip_id,
        new_status,
        eval_result["margin_min"],
        leg1_delay_min=new_delay,
        last_ping_age_min=new_ping_age,
        fog_density=new_fog,
        traveler_profile=new_profile,
        traveler_type=new_traveler_type,
    )
    trip["status"] = new_status
    trip["margin_min"] = eval_result["margin_min"]
    trip["traveler_profile"] = new_profile
    trip["traveler_type"] = new_traveler_type
    alert_sent = _dispatch_and_store_alerts(
        trip_id, old_alert_state, new_status, trip, eval_result
    )
    return response(
        200,
        {
            "trip_id": trip_id,
            "old_status": old_status,
            "new_status": new_status,
            "sns_alert_sent": alert_sent,
            "evaluation": eval_result,
            "weather": weather,
            "alert_summary": _alert_summary(trip),
            "rescue_url": _rescue_url(trip_id),
            **_historical_fields(eval_result),
        },
    )


def _feedback_integer(body: dict[str, Any], key: str) -> int:
    return _nonnegative_integer(body.get(key), key)


def handle_feedback(body: dict[str, Any]) -> dict[str, Any]:
    trip_id = _trip_identifier(body.get("trip_id"))
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})
    trip = get_trip(trip_id)
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})

    try:
        actual_delay = _feedback_integer(body, "actual_delay_min")
        recovered = _feedback_integer(body, "recovered_min")
        walk_time = _feedback_integer(body, "walk_time_min")
    except (TypeError, ValueError, OverflowError) as error:
        return response(400, {"error": str(error)})

    crowd_level = str(body.get("crowd_level", "")).strip().lower()
    if crowd_level not in ("quiet", "busy", "packed"):
        return response(400, {"error": "crowd_level must be Quiet, Busy, or Packed."})
    day_type = str(body.get("day_type", "")).strip().lower()
    if day_type not in ("weekday", "weekend", "holiday"):
        return response(
            400, {"error": "day_type must be weekday, weekend, or holiday."}
        )
    made_connection = body.get("made_connection")
    if not isinstance(made_connection, bool):
        return response(400, {"error": "made_connection must be true or false."})

    record_feedback(
        str(trip["leg1_train"]),
        str(trip["junction"]),
        actual_delay,
        recovered,
        walk_time,
        crowd_level,
        day_type,
        made_connection,
    )
    return response(200, {"trip_id": trip_id, "feedback_saved": True})


def handle_scheduled_monitor() -> dict[str, Any]:
    """Monitor active trips using cached junction weather and historical context."""
    alerts_sent = 0
    checked = 0
    skipped_stopped = 0
    skipped_history = 0
    trip_evaluations: list[dict[str, Any]] = []

    for trip in scan_all_trips():
        trip_id = str(trip.get("trip_id", ""))
        if trip_id.startswith(("hist#", "crowd#")):
            skipped_history += 1
            continue
        if trip.get("active") is False or trip.get("status") == "STOPPED":
            skipped_stopped += 1
            continue

        checked += 1
        old_status = str(trip.get("status", "GREEN"))
        old_alert_state = str(trip.get("last_alert_state") or old_status)
        new_ping_age = int(trip.get("last_ping_age_min", 0)) + 5
        trip["last_ping_age_min"] = new_ping_age
        hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
        eval_result, weather = _evaluate_with_weather(trip, hist_ctx)
        new_status = eval_result["status"]
        update_trip_status(
            trip_id,
            new_status,
            eval_result["margin_min"],
            last_ping_age_min=new_ping_age,
        )
        trip["status"] = new_status
        trip["margin_min"] = eval_result["margin_min"]
        alert_sent = _dispatch_and_store_alerts(
            trip_id, old_alert_state, new_status, trip, eval_result
        )
        trip_evaluations.append(
            {
                "trip_id": trip_id,
                "evaluation": eval_result,
                "weather": weather,
                "sns_alert_sent": alert_sent,
                "alert_summary": _alert_summary(trip),
                "rescue_url": _rescue_url(trip_id),
                **_historical_fields(eval_result),
            }
        )
        if alert_sent:
            alerts_sent += 1

    return {
        "checked_trips": checked,
        "sns_alerts_sent": alerts_sent,
        "skipped_stopped": skipped_stopped,
        "skipped_history": skipped_history,
        "trips": trip_evaluations,
    }


def lambda_handler(event: dict[str, Any], _context: Any) -> Any:
    global _REQUEST_ID
    _REQUEST_ID = None
    if not isinstance(event, dict):
        return response(400, {"error": "Request event must be a JSON object."})

    request_context = event.get("requestContext") or {}
    if not isinstance(request_context, dict):
        request_context = {}
    _REQUEST_ID = (
        getattr(_context, "aws_request_id", None)
        or request_context.get("requestId")
        or event.get("id")
    )
    if isinstance(event, dict) and event.get("source") == "aws.events":
        result = handle_scheduled_monitor()
        if _REQUEST_ID:
            result["request_id"] = _REQUEST_ID
        return result

    http_info = request_context.get("http") or {}
    if not isinstance(http_info, dict):
        http_info = {}
    method = str(http_info.get("method", "")).upper()
    path = str(event.get("rawPath") or "/")

    if method == "OPTIONS":
        return response(200, {"ok": True})

    if method == "GET" and path.endswith("/trains/between"):
        return handle_trains_between(_event_query_parameters(event))
    if method == "GET" and path.endswith("/status"):
        return handle_get_status(_event_query_parameters(event))
    if method == "POST":
        raw_body = event.get("body") or "{}"
        try:
            body = json.loads(raw_body) if isinstance(raw_body, str) else raw_body
        except (json.JSONDecodeError, TypeError, ValueError):
            return response(400, {"error": "Request body must contain valid JSON."})
        if not isinstance(body, dict):
            return response(400, {"error": "Request body must be a JSON object."})

        if path.endswith("/trip"):
            return handle_create_trip(body)
        if path.endswith("/stop-trip"):
            return handle_stop_trip(body)
        if path.endswith("/simulate-delay"):
            return handle_simulate_delay(body)
        if path.endswith("/feedback"):
            return handle_feedback(body)

    return response(404, {"error": f"Unsupported route: {method} {path}"})
