import http.client
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


RAIL_API_KEY = os.environ.get("RAIL_API_KEY", "").strip()
RAIL_API_BASE_URL = "https://api.railradar.in/v1/trains"
_TRAIN_BETWEEN_CACHE: dict[tuple[str, str, str], tuple[float, dict[str, Any]]] = {}
_TRAIN_BETWEEN_CACHE_TTL_SECONDS = 300
_TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS = 60
_TRAIN_BETWEEN_RATE_LIMIT_CACHE_TTL_SECONDS = 180


def _fetch_json(url: str) -> Any:
    request = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {RAIL_API_KEY}"},
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=6) as result:
        return json.loads(result.read().decode("utf-8"))


def _train_records(payload: Any) -> list[dict[str, Any]]:
    preferred_keys = {"trains", "results", "items", "availabletrains", "trainlist"}

    def find_records(node: Any) -> list[dict[str, Any]]:
        if isinstance(node, list):
            records = [item for item in node if isinstance(item, dict)]
            if records:
                return records
            for item in node:
                result = find_records(item)
                if result:
                    return result
        elif isinstance(node, dict):
            for key, value in node.items():
                if re.sub(r"[^a-z]", "", str(key).lower()) in preferred_keys:
                    result = find_records(value)
                    if result:
                        return result
            for value in node.values():
                result = find_records(value)
                if result:
                    return result
        return []

    return find_records(payload)


def _first_value(node: dict[str, Any], keys: tuple[str, ...]) -> Any:
    values_by_key = {
        re.sub(r"[^a-z0-9]", "", str(key).lower()): value
        for key, value in node.items()
    }
    normalized_keys = [re.sub(r"[^a-z0-9]", "", key.lower()) for key in keys]
    for normalized_key in normalized_keys:
        value = values_by_key.get(normalized_key)
        if value is not None and (not isinstance(value, str) or value.strip()):
            return value
    return None


def _clock_time(value: Any) -> str:
    if isinstance(value, dict):
        value = _first_value(value, ("time", "scheduledTime", "value", "departureTime", "arrivalTime"))
    if value is None:
        return ""
    text = str(value).strip()
    match = re.search(r"(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2})?", text)
    if not match:
        return ""
    hour = int(match.group(1))
    minute = int(match.group(2))
    meridiem = re.match(r"\s*(AM|PM)\b", text[match.end():], re.IGNORECASE)
    if meridiem:
        if hour < 1 or hour > 12:
            return ""
        if meridiem.group(1).upper() == "AM":
            hour = 0 if hour == 12 else hour
        else:
            hour = 12 if hour == 12 else hour + 12
    if hour > 23 or minute > 59:
        return ""
    return f"{hour:02d}:{minute:02d}"


def _train_schedule_time(
    details: dict[str, Any],
    keys: tuple[str, ...],
    nested_key: str,
    nested_keys: tuple[str, ...],
) -> str:
    for key in keys:
        parsed = _clock_time(_first_value(details, (key,)))
        if parsed:
            return parsed

    nested = _first_value(details, (nested_key,))
    if isinstance(nested, dict):
        for key in nested_keys:
            parsed = _clock_time(_first_value(nested, (key,)))
            if parsed:
                return parsed
    return ""


def _normalize_train_records(payload: Any) -> list[dict[str, str]]:
    normalized: list[dict[str, str]] = []
    for record in _train_records(payload):
        nested_train = record.get("train")
        details = {**record, **nested_train} if isinstance(nested_train, dict) else record
        train_number = _first_value(
            details,
            ("trainNumber", "train_number", "trainNo", "train_no", "number"),
        )
        if train_number is None or not str(train_number).strip():
            continue
        number = str(train_number).strip()
        train_name_value = _first_value(details, ("trainName", "train_name", "name"))
        train_name = str(train_name_value).strip() if train_name_value is not None else ""
        status_value = _first_value(
            details,
            ("status", "liveStatus", "live_status", "runningStatus", "running_status"),
        )
        normalized.append(
            {
                "train_number": number,
                "train_name": train_name or f"Train {number}",
                "departure_time": _train_schedule_time(
                    details,
                    (
                        "scheduledDeparture", "scheduled_departure", "departureTime", "departure_time",
                        "from_std", "std", "departs", "departure", "sourceDepartureTime", "fromTime",
                    ),
                    "from",
                    ("scheduledDeparture", "scheduled_departure", "departureTime", "departure_time", "std", "time"),
                ),
                "arrival_time": _train_schedule_time(
                    details,
                    (
                        "scheduledArrival", "scheduled_arrival", "arrivalTime", "arrival_time",
                        "to_sta", "sta", "arrives", "arrival", "destinationArrivalTime", "toTime",
                    ),
                    "to",
                    ("scheduledArrival", "scheduled_arrival", "arrivalTime", "arrival_time", "sta", "time"),
                ),
                "status": str(status_value).strip() if status_value is not None else "Status unavailable",
            }
        )
    return normalized


def _trains_between_fallback(message: str) -> dict[str, Any]:
    return {"trains": [], "source": "stored_fallback", "message": message}


def _cache_train_result(
    cache_key: tuple[str, str, str],
    result: dict[str, Any],
    ttl_seconds: int,
    now: float,
) -> None:
    if cache_key not in _TRAIN_BETWEEN_CACHE and len(_TRAIN_BETWEEN_CACHE) >= 256:
        for expired_key, (expires_at, _) in list(_TRAIN_BETWEEN_CACHE.items()):
            if expires_at <= now:
                _TRAIN_BETWEEN_CACHE.pop(expired_key, None)
        if len(_TRAIN_BETWEEN_CACHE) >= 256:
            _TRAIN_BETWEEN_CACHE.pop(next(iter(_TRAIN_BETWEEN_CACHE)))
    _TRAIN_BETWEEN_CACHE[cache_key] = (now + ttl_seconds, result)


def fetch_railradar_trains_between(
    from_code: str,
    to_code: str,
    date: str,
) -> dict[str, Any]:
    """Fetch route-specific train schedules, briefly caching requests per warm Lambda."""
    cache_key = (from_code.upper(), to_code.upper(), date)
    now = time.monotonic()
    cached = _TRAIN_BETWEEN_CACHE.get(cache_key)
    if cached and cached[0] > now:
        return {**cached[1], "trains": [dict(train) for train in cached[1]["trains"]]}
    if cached:
        _TRAIN_BETWEEN_CACHE.pop(cache_key, None)

    if not RAIL_API_KEY:
        result = _trains_between_fallback("Live train search is not configured; enter train details manually.")
        _cache_train_result(cache_key, result, _TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS, now)
        return result

    route = "/".join(urllib.parse.quote(value, safe="") for value in cache_key[:2])
    query = urllib.parse.urlencode({"date": date, "live": "true"})
    url = f"{RAIL_API_BASE_URL}/between/{route}?{query}"
    try:
        payload = _fetch_json(url)
    except urllib.error.HTTPError as error:
        if error.code == 429:
            result = _trains_between_fallback("RailRadar rate limit reached; enter train details manually.")
            ttl = _TRAIN_BETWEEN_RATE_LIMIT_CACHE_TTL_SECONDS
        elif error.code == 404:
            result = _trains_between_fallback("No trains were found for this route and date; enter train details manually.")
            ttl = _TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS
        elif error.code == 400:
            result = _trains_between_fallback("RailRadar could not find this route; enter train details manually.")
            ttl = _TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS
        else:
            result = _trains_between_fallback("Live train search is temporarily unavailable; enter train details manually.")
            ttl = _TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS
        _cache_train_result(cache_key, result, ttl, now)
        return result
    except (
        urllib.error.URLError,
        TimeoutError,
        OSError,
        json.JSONDecodeError,
        UnicodeError,
        http.client.HTTPException,
        ValueError,
    ):
        result = _trains_between_fallback("Live train search is temporarily unavailable; enter train details manually.")
        _cache_train_result(cache_key, result, _TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS, now)
        return result

    trains = _normalize_train_records(payload)
    result = {
        "trains": trains,
        "source": "railradar_live",
        "message": None if trains else "No trains were found for this route and date; enter train details manually.",
    }
    cache_ttl = _TRAIN_BETWEEN_CACHE_TTL_SECONDS if trains else _TRAIN_BETWEEN_ERROR_CACHE_TTL_SECONDS
    _cache_train_result(cache_key, result, cache_ttl, now)
    return {**result, "trains": [dict(train) for train in trains]}


def _number(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, dict):
        for key in ("minutes", "value", "delayMinutes", "delay_minutes"):
            if key in value:
                return _number(value[key])
        return None
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return None


def fetch_railradar_delay(train_number: Any) -> tuple[int | None, str]:
    """Fetch a current delay for an explicitly requested live check."""
    if not RAIL_API_KEY:
        return None, "missing_key"

    try:
        train = urllib.parse.quote(str(train_number), safe="")
        payload = _fetch_json(f"{RAIL_API_BASE_URL}/{train}/live")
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

    data = payload.get("data") or payload
    if not isinstance(data, dict):
        return None, "fallback_stored"

    delays = [data.get("delayMinutes"), data.get("delay_minutes")]
    location = data.get("currentLocation") or data.get("current_location")
    if isinstance(location, dict):
        delays.extend((location.get("delayMinutes"), location.get("delay_minutes")))

    for delay in delays:
        parsed = _number(delay)
        if parsed is not None:
            return parsed, "railradar_live"
    return None, "fallback_stored"


def _find_numeric_value(node: Any, keys: set[str]) -> int | None:
    if isinstance(node, dict):
        for key, value in node.items():
            normalized = re.sub(r"[^a-z0-9]", "", str(key).lower())
            if normalized in keys:
                parsed = _number(value)
                if parsed is not None and parsed >= 0:
                    return parsed
        for value in node.values():
            result = _find_numeric_value(value, keys)
            if result is not None:
                return result
    elif isinstance(node, list):
        for value in node:
            result = _find_numeric_value(value, keys)
            if result is not None:
                return result
    return None


def fetch_railradar_progress(train_number: Any) -> dict[str, int | None]:
    """Read optional progress values when the live provider exposes them."""
    empty = {"remaining_distance_km": None}
    if not RAIL_API_KEY:
        return empty

    try:
        train = urllib.parse.quote(str(train_number), safe="")
        payload = _fetch_json(f"{RAIL_API_BASE_URL}/{train}/live")
    except (
        urllib.error.URLError,
        TimeoutError,
        OSError,
        json.JSONDecodeError,
        UnicodeError,
        http.client.HTTPException,
        ValueError,
    ):
        return empty

    if not isinstance(payload, dict):
        return empty
    return {
        "remaining_distance_km": _find_numeric_value(
            payload,
            {
                "remainingdistancekm",
                "distancetodestinationkm",
                "distanceleftkm",
                "distanceremainingkm",
            },
        ),
    }


def _station_code(value: Any) -> str:
    station = str(value).strip()
    match = re.search(r"\(([A-Za-z0-9]+)\)\s*$", station)
    return match.group(1) if match else station


def _station_matches(node: Any, station_code: str) -> bool:
    if not isinstance(node, dict):
        return False
    for key in ("stationCode", "station_code", "station", "code", "stopCode"):
        value = node.get(key)
        if isinstance(value, str) and value.strip().upper() == station_code:
            return True
    return False


def _average_delay_from_station(node: Any) -> int | None:
    preferred: list[int] = []
    fallback: list[int] = []
    average_keys = (
        "avgarrivaldelay",
        "averagearrivaldelay",
        "arrivaldelayavg",
        "arrivaldelayminutes",
        "avgdelay",
        "averagedelay",
        "meandelay",
        "avg_delay",
        "average_delay",
        "avg_arrival_delay",
        "average_arrival_delay",
    )

    def visit(value: Any) -> None:
        if isinstance(value, dict):
            for key, child in value.items():
                normalized = re.sub(r"[^a-z]", "", str(key).lower())
                candidate = _number(child)
                if candidate is not None and "delay" in normalized:
                    is_average = any(token in normalized for token in ("avg", "average", "mean"))
                    if normalized in average_keys or is_average:
                        if "arrival" in normalized:
                            preferred.append(candidate)
                        else:
                            fallback.append(candidate)
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(node)
    values = preferred or fallback
    return values[0] if values else None


def _find_station_delay(node: Any, station_code: str) -> int | None:
    if _station_matches(node, station_code):
        result = _average_delay_from_station(node)
        if result is not None:
            return result

    if isinstance(node, dict):
        for key, child in node.items():
            if str(key).strip().upper() == station_code:
                result = _average_delay_from_station(child)
                if result is not None:
                    return result
            if _station_matches(child, station_code):
                result = _average_delay_from_station(child)
                if result is not None:
                    return result
            result = _find_station_delay(child, station_code)
            if result is not None:
                return result
    elif isinstance(node, list):
        for child in node:
            result = _find_station_delay(child, station_code)
            if result is not None:
                return result
    return None


def fetch_railradar_avg_delay(train_number: Any, station_code: Any) -> int | None:
    """Fetch the historical average arrival delay for a station, if available."""
    if not RAIL_API_KEY:
        return None

    try:
        train = urllib.parse.quote(str(train_number), safe="")
        station = _station_code(station_code).upper()
        payload = _fetch_json(f"{RAIL_API_BASE_URL}/{train}/delay")
    except (
        urllib.error.URLError,
        TimeoutError,
        OSError,
        json.JSONDecodeError,
        UnicodeError,
        http.client.HTTPException,
        ValueError,
    ):
        return None

    if not isinstance(payload, dict):
        return None
    data = payload.get("data") or payload
    return _find_station_delay(data, station)
