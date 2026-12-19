import json
import http.client
import os
import time
import uuid
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal
import boto3

TABLE_NAME = os.environ["TABLE_NAME"]
SNS_TOPIC_ARN = os.environ["SNS_TOPIC_ARN"]
RAIL_API_KEY = os.environ.get("RAIL_API_KEY", "").strip()

dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(TABLE_NAME)
sns = boto3.client("sns")

# Base platform-transfer walk time (minutes) by Indian Railways NSG station tier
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

CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
}


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body, cls=DecimalEncoder),
    }


def parse_hhmm(value):
    """Converts 'HH:MM' into minutes since midnight (or accepts an integer)."""
    if isinstance(value, (int, float, Decimal)):
        return int(value)
    parts = str(value).strip().split(":")
    return int(parts[0]) * 60 + int(parts[1])


def compute_walk_time(nsg_tier, traveler_profile, fog_density):
    base = NSG_WALK_MINUTES.get(str(nsg_tier).upper(), 12)
    extra_profile = PROFILE_EXTRA_MINUTES.get(str(traveler_profile).lower(), 0)
    extra_fog = FOG_EXTRA_MINUTES.get(str(fog_density).lower(), 0)
    return base + extra_profile + extra_fog


def compute_stale_buffer(last_ping_age_min):
    """Patchy-update rule: >15 min silent feed adds conservative delay buffer."""
    age = int(last_ping_age_min)
    if age <= 15:
        return 0
    silent_blocks = (age - 1) // 15
    return min(silent_blocks * 10, 60)


def build_ticket_rules(leg1_delay_min, status):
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


def evaluate_trip(trip):
    leg1_arr = int(trip["leg1_arr_min"])
    leg2_dep = int(trip["leg2_dep_min"])
    if leg2_dep < leg1_arr:
        leg2_dep += 1440

    reported_delay = int(trip.get("leg1_delay_min", 0))
    ping_age = int(trip.get("last_ping_age_min", 0))
    fog_density = str(trip.get("fog_density", "dense")).lower()
    nsg_tier = str(trip.get("nsg_tier", "NSG-1")).upper()
    profile = str(trip.get("traveler_profile", "solo")).lower()

    walk_min = compute_walk_time(nsg_tier, profile, fog_density)
    stale_buffer = compute_stale_buffer(ping_age)
    effective_delay = reported_delay + stale_buffer

    effective_arr = leg1_arr + effective_delay
    margin_min = leg2_dep - effective_arr - walk_min

    if margin_min >= 25:
        status = "GREEN"
        action = "Safe connection margin. Stay on your primary plan."
    elif margin_min >= 0:
        status = "AMBER"
        action = "Tight transfer window. Ready your backup train option and confirm platform exit early."
    else:
        status = "RED"
        action = "High missed-connection risk. Switch to backup train strategy using legal ticketing rules below."

    patchy_note = (
        f"Data silent for {ping_age} min; applied conservative +{stale_buffer} min worst-case buffer."
        if stale_buffer > 0
        else "Live feed fresh (<=15 min)."
    )

    return {
        "status": status,
        "margin_min": margin_min,
        "walk_time_min": walk_min,
        "stale_buffer_min": stale_buffer,
        "effective_delay_min": effective_delay,
        "patchy_data_note": patchy_note,
        "action": action,
        "ticket_rules": build_ticket_rules(effective_delay, status),
    }


def maybe_send_sns_alert(trip_id, old_status, new_status, trip, eval_result):
    """Zero-spam rule: publish ONLY when status CHANGES and enters AMBER/RED."""
    if old_status == new_status or new_status not in ("AMBER", "RED"):
        return False

    subject = f"Fog Mode {new_status}: Trip {trip_id[:20]} ({trip.get('junction', 'Junction')})"
    rules_text = "\n".join(f"- {r}" for r in eval_result["ticket_rules"])
    message = (
        f"Fog Mode Alert — Status changed {old_status} -> {new_status}\n"
        f"Trip ID: {trip_id}\n"
        f"Route: {trip.get('leg1_train', 'Leg 1')} -> {trip.get('leg2_train', 'Leg 2')} at {trip.get('junction', 'Junction')} ({trip.get('nsg_tier', 'NSG-1')})\n"
        f"Reported Leg 1 Delay: {trip.get('leg1_delay_min', 0)} min | Worst-case Buffer: +{eval_result['stale_buffer_min']} min\n"
        f"Station Walk Time: {eval_result['walk_time_min']} min ({trip.get('fog_density', 'dense')} fog, {trip.get('traveler_profile', 'solo')})\n"
        f"Remaining Margin: {eval_result['margin_min']} min\n\n"
        f"Recommended Action:\n{eval_result['action']}\n\n"
        f"Indian Railways Ticket Rules:\n{rules_text}\n"
    )

    sns.publish(
        TopicArn=SNS_TOPIC_ARN,
        Subject=subject[:100],
        Message=message,
    )
    return True


def fetch_railradar_delay(train_number):
    """Fetch a train's current delay only for an explicitly requested live check."""
    if not RAIL_API_KEY:
        return None, "missing_key"

    try:
        url = (
            "https://api.railradar.in/v1/trains/"
            f"{urllib.parse.quote(str(train_number), safe='')}/live"
        )
        request = urllib.request.Request(
            url,
            headers={"Authorization": f"Bearer {RAIL_API_KEY}"},
            method="GET",
        )
        with urllib.request.urlopen(request, timeout=6) as result:
            payload = json.loads(result.read().decode("utf-8"))
    except (
        urllib.error.URLError,
        TimeoutError,
        OSError,
        json.JSONDecodeError,
        UnicodeError,
        http.client.HTTPException,
        ValueError,
    ):
        return None, "fallback_stored"

    if not isinstance(payload, dict):
        return None, "fallback_stored"

    delays = [payload.get("delayMinutes"), payload.get("delay_minutes")]
    location = payload.get("currentLocation")
    if isinstance(location, dict):
        delays.append(location.get("delayMinutes"))

    for delay in delays:
        if isinstance(delay, bool) or delay is None:
            continue
        try:
            return int(delay), "railradar_live"
        except (TypeError, ValueError, OverflowError):
            continue
    return None, "fallback_stored"


def handle_create_trip(body):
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

    eval_result = evaluate_trip(trip)
    trip["status"] = eval_result["status"]
    trip["margin_min"] = eval_result["margin_min"]

    table.put_item(Item=trip)
    alert_sent = maybe_send_sns_alert(trip_id, "NEW", eval_result["status"], trip, eval_result)

    return response(201, {
        "trip_id": trip_id,
        "trip": trip,
        "evaluation": eval_result,
        "sns_alert_sent": alert_sent,
    })


def handle_stop_trip(body):
    trip_id = body.get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})

    table.update_item(
        Key={"trip_id": trip_id},
        UpdateExpression="SET active = :a, #s = :s",
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":a": False, ":s": "STOPPED"},
    )

    return response(200, {
        "trip_id": trip_id,
        "status": "STOPPED",
        "active": False,
    })


def handle_get_status(query_params):
    trip_id = (query_params or {}).get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id query parameter."})

    res = table.get_item(Key={"trip_id": trip_id})
    trip = res.get("Item")
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})

    data_source = "dynamodb_stored"
    alert_sent = False
    if (query_params or {}).get("live") == "1":
        live_delay, data_source = fetch_railradar_delay(trip["leg1_train"])
        if live_delay is not None:
            old_status = str(trip.get("status", "GREEN"))
            trip["leg1_delay_min"] = live_delay
            trip["last_ping_age_min"] = 0
            eval_result = evaluate_trip(trip)
            new_status = eval_result["status"]
            trip["status"] = new_status
            trip["margin_min"] = eval_result["margin_min"]

            table.update_item(
                Key={"trip_id": trip_id},
                UpdateExpression=(
                    "SET leg1_delay_min = :d, last_ping_age_min = :p, "
                    "#s = :s, margin_min = :m"
                ),
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={
                    ":d": live_delay,
                    ":p": 0,
                    ":s": new_status,
                    ":m": eval_result["margin_min"],
                },
            )
            alert_sent = maybe_send_sns_alert(
                trip_id, old_status, new_status, trip, eval_result
            )
        else:
            eval_result = evaluate_trip(trip)
    else:
        eval_result = evaluate_trip(trip)

    return response(200, {
        "trip_id": trip_id,
        "trip": trip,
        "evaluation": eval_result,
        "data_source": data_source,
        "sns_alert_sent": alert_sent,
    })


def handle_simulate_delay(body):
    trip_id = body.get("trip_id")
    if not trip_id:
        return response(400, {"error": "Missing trip_id in request body."})

    res = table.get_item(Key={"trip_id": trip_id})
    trip = res.get("Item")
    if not trip:
        return response(404, {"error": f"Trip {trip_id} not found."})

    old_status = str(trip.get("status", "GREEN"))
    new_delay = int(body.get("leg1_delay_min", trip.get("leg1_delay_min", 0)))
    new_ping_age = int(body.get("last_ping_age_min", trip.get("last_ping_age_min", 0)))
    new_fog = str(body.get("fog_density", trip.get("fog_density", "dense"))).lower()

    trip["leg1_delay_min"] = new_delay
    trip["last_ping_age_min"] = new_ping_age
    trip["fog_density"] = new_fog

    eval_result = evaluate_trip(trip)
    new_status = eval_result["status"]

    table.update_item(
        Key={"trip_id": trip_id},
        UpdateExpression=(
            "SET leg1_delay_min = :d, last_ping_age_min = :p, "
            "fog_density = :f, #s = :s, margin_min = :m"
        ),
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={
            ":d": new_delay,
            ":p": new_ping_age,
            ":f": new_fog,
            ":s": new_status,
            ":m": eval_result["margin_min"],
        },
    )

    alert_sent = maybe_send_sns_alert(trip_id, old_status, new_status, trip, eval_result)

    return response(200, {
        "trip_id": trip_id,
        "old_status": old_status,
        "new_status": new_status,
        "sns_alert_sent": alert_sent,
        "evaluation": eval_result,
    })


def handle_scheduled_monitor():
    """Called every 5 minutes by EventBridge rule."""
    scan = table.scan()
    items = scan.get("Items", [])
    alerts_sent = 0
    checked = 0
    skipped_stopped = 0

    for trip in items:
        if trip.get("active") is False or trip.get("status") == "STOPPED":
            skipped_stopped += 1
            continue

        checked += 1
        trip_id = trip["trip_id"]
        old_status = str(trip.get("status", "GREEN"))
        new_ping_age = int(trip.get("last_ping_age_min", 0)) + 5
        trip["last_ping_age_min"] = new_ping_age

        eval_result = evaluate_trip(trip)
        new_status = eval_result["status"]

        table.update_item(
            Key={"trip_id": trip_id},
            UpdateExpression="SET last_ping_age_min = :p, #s = :s, margin_min = :m",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={
                ":p": new_ping_age,
                ":s": new_status,
                ":m": eval_result["margin_min"],
            },
        )

        if maybe_send_sns_alert(trip_id, old_status, new_status, trip, eval_result):
            alerts_sent += 1

    return {
        "checked_trips": checked,
        "sns_alerts_sent": alerts_sent,
        "skipped_stopped": skipped_stopped,
    }


def lambda_handler(event, context):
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

    return response(404, {"error": f"Unsupported route: {method} {path}"})
