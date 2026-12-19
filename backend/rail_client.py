import http.client
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


RAIL_API_KEY = os.environ.get("RAIL_API_KEY", "").strip()
RAIL_API_BASE_URL = "https://api.railradar.in/v1/trains"


def _fetch_json(url: str) -> Any:
    request = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {RAIL_API_KEY}"},
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=6) as result:
        return json.loads(result.read().decode("utf-8"))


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
