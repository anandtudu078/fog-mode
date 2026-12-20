import http.client
import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any


JUNCTION_COORDS: dict[str, tuple[float, float]] = {
    "HWH": (22.5851, 88.3468),
    "NDLS": (28.6425, 77.2194),
    "PNBE": (25.6093, 85.1376),
    "DDU": (25.2816, 83.1191),
    "DHN": (23.7957, 86.4304),
    "RNC": (23.3441, 85.3096),
    "HTE": (23.3150, 85.2850),
    "TATA": (22.7788, 86.2029),
    "CNB": (26.4499, 80.3319),
    "LKO": (26.8467, 80.9462),
    "AGC": (27.1767, 78.0081),
    "BJU": (25.4848, 86.0200),
    "GAYA": (24.7955, 84.9994),
    "ASN": (23.6889, 86.9661),
    "BPL": (23.2699, 77.4126),
    "JHS": (25.4484, 78.5685),
    "ALD": (25.4358, 81.8463),
    "PRYJ": (25.4358, 81.8463),
    "ALD/PRYJ": (25.4358, 81.8463),
    "ADI": (23.0225, 72.5714),
    "CSMT": (18.9402, 72.8356),
    "MAS": (13.0827, 80.2707),
    "SBC": (12.9767, 77.5713),
    "SDAH": (22.5726, 88.3639),
    "DLI": (28.6619, 77.2280),
    "ANVT": (28.6170, 77.2860),
    "GKP": (26.7606, 83.3732),
    "UMB": (30.3782, 76.7767),
    "BKSC": (23.6693, 86.1511),
    "JSME": (24.5135, 86.6455),
    "KQR": (24.1800, 85.5200),
    "GMO": (23.8730, 86.1510),
}

_WEATHER_CACHE: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}
_WEATHER_CACHE_TTL_SECONDS = 30 * 60
_WEATHER_CACHE_MAX_ENTRIES = 256
_IST = timezone(timedelta(hours=5, minutes=30))
_UNKNOWN_WEATHER = {
    "fog_level": "UNKNOWN",
    "fog_multiplier": 1.0,
    "visibility_m": None,
    "weather_code": None,
    "temperature_c": None,
    "cloud_cover_pct": None,
}


def _current_ist_hour() -> str:
    return datetime.now(_IST).replace(minute=0, second=0, microsecond=0).isoformat()


def _junction_code(value: Any) -> str:
    text = str(value or "").strip().upper()
    if "(" in text and ")" in text:
        candidate = text.rsplit("(", 1)[-1].split(")", 1)[0].strip()
        if candidate:
            return candidate
    return text


def _finite_number(value: Any) -> float:
    if isinstance(value, bool):
        raise ValueError("Invalid weather value")
    parsed = float(value)
    if not math.isfinite(parsed):
        raise ValueError("Invalid weather value")
    return parsed


def _classify_weather(
    visibility_m: int,
    weather_code: int,
) -> tuple[str, float]:
    if visibility_m < 200 or weather_code in (45, 48):
        return "FOG_DENSE", 1.30
    if visibility_m < 1000:
        return "FOG_MODERATE", 1.15
    return "CLEAR", 1.00


def _fetch_weather(latitude: float, longitude: float) -> dict[str, Any]:
    query = urllib.parse.urlencode(
        {
            "latitude": latitude,
            "longitude": longitude,
            "current": "temperature_2m,weather_code,cloud_cover",
            "hourly": "visibility,weather_code",
            "forecast_days": 1,
            "timezone": "Asia/Kolkata",
        }
    )
    request = urllib.request.Request(
        f"https://api.open-meteo.com/v1/forecast?{query}",
        headers={"Accept": "application/json"},
        method="GET",
    )
    with urllib.request.urlopen(request, timeout=4) as result:
        data = json.loads(result.read().decode("utf-8"))

    if not isinstance(data, dict):
        raise ValueError("Malformed Open-Meteo response")
    current = data.get("current")
    hourly = data.get("hourly")
    if not isinstance(current, dict) or not isinstance(hourly, dict):
        raise ValueError("Malformed Open-Meteo response")

    current_time = current.get("time")
    times = hourly.get("time")
    visibility_values = hourly.get("visibility")
    if (
        not isinstance(current_time, str)
        or len(current_time) < 13
        or not isinstance(times, list)
        or not isinstance(visibility_values, list)
    ):
        raise ValueError("Malformed Open-Meteo response")

    hour_prefix = current_time[:13]
    try:
        visibility_index = next(
            index for index, timestamp in enumerate(times)
            if isinstance(timestamp, str) and timestamp[:13] == hour_prefix
        )
        visibility = int(_finite_number(visibility_values[visibility_index]))
        temperature = _finite_number(current["temperature_2m"])
        code = int(_finite_number(current["weather_code"]))
        cloud_cover = int(_finite_number(current["cloud_cover"]))
    except (KeyError, IndexError, StopIteration, TypeError) as error:
        raise ValueError("Malformed Open-Meteo response") from error

    fog_level, fog_multiplier = _classify_weather(visibility, code)
    return {
        "fog_level": fog_level,
        "fog_multiplier": fog_multiplier,
        "visibility_m": visibility,
        "weather_code": code,
        "temperature_c": temperature,
        "cloud_cover_pct": cloud_cover,
    }


def fetch_junction_weather(junction_code: Any) -> dict[str, Any]:
    """Return current junction weather, failing open when Open-Meteo is unavailable."""
    code = _junction_code(junction_code)
    cache_key = (code, _current_ist_hour())
    now = time.monotonic()
    cached = _WEATHER_CACHE.get(cache_key)
    if cached and cached[0] > now:
        return dict(cached[1])

    coords = JUNCTION_COORDS.get(code)
    weather = dict(_UNKNOWN_WEATHER)
    if coords is not None:
        try:
            weather = _fetch_weather(*coords)
        except (
            http.client.HTTPException,
            urllib.error.URLError,
            TimeoutError,
            OSError,
            ValueError,
            TypeError,
            OverflowError,
        ):
            pass

    for expired_key, (expires_at, _) in list(_WEATHER_CACHE.items()):
        if expires_at <= now:
            _WEATHER_CACHE.pop(expired_key, None)
    if len(_WEATHER_CACHE) >= _WEATHER_CACHE_MAX_ENTRIES:
        oldest_key = min(_WEATHER_CACHE, key=lambda key: _WEATHER_CACHE[key][0])
        _WEATHER_CACHE.pop(oldest_key, None)
    _WEATHER_CACHE[cache_key] = (now + _WEATHER_CACHE_TTL_SECONDS, weather)
    return dict(weather)