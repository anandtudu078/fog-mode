import json
import time
import uuid
from decimal import Decimal
from typing import Any

from alerts import maybe_send_sns_alert
from decision_engine import evaluate_trip, parse_hhmm
from rail_client import fetch_railradar_avg_delay, fetch_railradar_delay
from repository import (
    get_trip,
    load_historical_context,
    record_feedback,
    save_trip,
    scan_all_trips,
    stop_trip,
    update_trip_status,
)


CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
}


class DecimalEncoder(json.JSONEncoder):
    def default(self, o: Any) -> Any:
        if isinstance(o, Decimal):
            return int(o) if o % 1 == 0 else float(o)
        return super().default(o)


def response(status_code: int, body: Any) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body, cls=DecimalEncoder),
    }


def handle_create_trip(body: dict[str, Any]) -> dict[str, Any]:
    now = int(time.time())
    trip_id = str(body.get("trip_id") or uuid.uuid4())
    trip = {
        "trip_id": trip_id,
        "junction": str(body.get("junction", "NDLS")),
        "nsg_tier": str(body.get("nsg_tier", "NSG-1")).upper(),
        "leg1_train": str(body.get("leg1_train", "12301")),
        "leg2_train": str(body.get("leg2_train", "12952")),
        "leg1_arr_min": parse_hhmm(body.get("leg1_arr", "10:00")),
        "leg2_dep_min": parse_hhmm(body.get("leg2_dep", "11:15")),
        "leg1_delay_min": int(body.get("leg1_delay_min", 0)),
        "last_ping_age_min": int(body.get("last_ping_age_min", 0)),
        "fog_density": str(body.get("fog_density", "dense")).lower(),
        "traveler_profile": str(body.get("traveler_profile", "solo")).lower(),
        "active": True,
        "created_at": now,
        "expires_at": now + 86400,
    }
    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    eval_result = evaluate_trip(trip, hist_ctx)
    trip["status"] = eval_result["status"]
    trip["margin_min"] = eval_result["margin_min"]

    save_trip(trip)
    alert_sent = maybe_send_sns_alert(
        trip_id, "NEW", eval_result["status"], trip, eval_result
    )
    return response(
        201,
        {
            "trip_id": trip_id,
            "trip": trip,
            "evaluation": eval_result,
            "sns_alert_sent": alert_sent,
        },
    )


def handle_stop_trip(body: dict[str, Any]) -> dict[str, Any]:
    trip_id = body.get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})

    stop_trip(str(trip_id))
    return response(
        200,
        {"trip_id": trip_id, "status": "STOPPED", "active": False},
    )


def handle_get_status(query_params: dict[str, Any] | None) -> dict[str, Any]:
    query_params = query_params or {}
    trip_id = query_params.get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id query parameter."})

    trip = get_trip(str(trip_id))
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})

    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    data_source = "dynamodb_stored"
    alert_sent = False
    external_avg_delay = None
    stopped = trip.get("active") is False or trip.get("status") == "STOPPED"

    if query_params.get("live") == "1" and not stopped:
        live_delay, data_source = fetch_railradar_delay(trip["leg1_train"])
        external_avg_delay = fetch_railradar_avg_delay(
            trip["leg1_train"], trip["junction"]
        )
        if live_delay is not None:
            old_status = str(trip.get("status", "GREEN"))
            trip["leg1_delay_min"] = live_delay
            trip["last_ping_age_min"] = 0
            eval_result = evaluate_trip(trip, hist_ctx, external_avg_delay)
            new_status = eval_result["status"]
            trip["status"] = new_status
            trip["margin_min"] = eval_result["margin_min"]
            update_trip_status(
                str(trip_id),
                new_status,
                eval_result["margin_min"],
                leg1_delay_min=live_delay,
                last_ping_age_min=0,
            )
            alert_sent = maybe_send_sns_alert(
                str(trip_id), old_status, new_status, trip, eval_result
            )
        else:
            eval_result = evaluate_trip(trip, hist_ctx, external_avg_delay)
    else:
        eval_result = evaluate_trip(trip, hist_ctx)
        if stopped:
            eval_result["status"] = "STOPPED"

    return response(
        200,
        {
            "trip_id": trip_id,
            "trip": trip,
            "evaluation": eval_result,
            "data_source": data_source,
            "sns_alert_sent": alert_sent,
        },
    )


def handle_simulate_delay(body: dict[str, Any]) -> dict[str, Any]:
    trip_id = body.get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})

    trip = get_trip(str(trip_id))
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})

    old_status = str(trip.get("status", "GREEN"))
    new_delay = int(body.get("leg1_delay_min", trip.get("leg1_delay_min", 0)))
    new_ping_age = int(body.get("last_ping_age_min", trip.get("last_ping_age_min", 0)))
    new_fog = str(body.get("fog_density", trip.get("fog_density", "dense"))).lower()
    trip["leg1_delay_min"] = new_delay
    trip["last_ping_age_min"] = new_ping_age
    trip["fog_density"] = new_fog

    hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
    eval_result = evaluate_trip(trip, hist_ctx)
    new_status = eval_result["status"]
    update_trip_status(
        str(trip_id),
        new_status,
        eval_result["margin_min"],
        leg1_delay_min=new_delay,
        last_ping_age_min=new_ping_age,
        fog_density=new_fog,
    )
    trip["status"] = new_status
    trip["margin_min"] = eval_result["margin_min"]
    alert_sent = maybe_send_sns_alert(
        str(trip_id), old_status, new_status, trip, eval_result
    )
    return response(
        200,
        {
            "trip_id": trip_id,
            "old_status": old_status,
            "new_status": new_status,
            "sns_alert_sent": alert_sent,
            "evaluation": eval_result,
        },
    )


def _feedback_integer(body: dict[str, Any], key: str) -> int:
    value = body.get(key)
    if value is None or isinstance(value, bool):
        raise ValueError(f"{key} must be a non-negative number.")
    parsed = int(value)
    if parsed < 0:
        raise ValueError(f"{key} must be a non-negative number.")
    return parsed


def handle_feedback(body: dict[str, Any]) -> dict[str, Any]:
    trip_id = body.get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})
    trip = get_trip(str(trip_id))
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


def handle_scheduled_monitor() -> dict[str, int]:
    """Monitor active trip items without making external API calls."""
    alerts_sent = 0
    checked = 0
    skipped_stopped = 0
    skipped_history = 0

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
        new_ping_age = int(trip.get("last_ping_age_min", 0)) + 5
        trip["last_ping_age_min"] = new_ping_age
        hist_ctx = load_historical_context(trip["leg1_train"], trip["junction"])
        eval_result = evaluate_trip(trip, hist_ctx)
        new_status = eval_result["status"]
        update_trip_status(
            trip_id,
            new_status,
            eval_result["margin_min"],
            last_ping_age_min=new_ping_age,
        )
        if maybe_send_sns_alert(trip_id, old_status, new_status, trip, eval_result):
            alerts_sent += 1

    return {
        "checked_trips": checked,
        "sns_alerts_sent": alerts_sent,
        "skipped_stopped": skipped_stopped,
        "skipped_history": skipped_history,
    }


def lambda_handler(event: dict[str, Any], _context: Any) -> Any:
    _ = _context
    if isinstance(event, dict) and event.get("source") == "aws.events":
        return handle_scheduled_monitor()

    http_info = (event.get("requestContext") or {}).get("http") or {}
    method = http_info.get("method", "").upper()
    path = event.get("rawPath", "/")

    if method == "OPTIONS":
        return response(200, {"ok": True})

    raw_body = event.get("body") or "{}"
    body = json.loads(raw_body) if isinstance(raw_body, str) else raw_body

    if method == "POST" and path.endswith("/trip"):
        return handle_create_trip(body)
    if method == "POST" and path.endswith("/stop-trip"):
        return handle_stop_trip(body)
    if method == "GET" and path.endswith("/status"):
        return handle_get_status(event.get("queryStringParameters"))
    if method == "POST" and path.endswith("/simulate-delay"):
        return handle_simulate_delay(body)
    if method == "POST" and path.endswith("/feedback"):
        return handle_feedback(body)

    return response(404, {"error": f"Unsupported route: {method} {path}"})
