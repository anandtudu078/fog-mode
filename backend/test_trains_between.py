import json
import os
import sys
from types import ModuleType, SimpleNamespace
import urllib.error
import urllib.request

os.environ.setdefault("TABLE_NAME", "fog_trips_test")
_boto3_stub = ModuleType("boto3")
_boto3_stub.resource = lambda *_args, **_kwargs: SimpleNamespace(Table=lambda *_table_args: object())
_previous_boto3 = sys.modules.get("boto3")
sys.modules["boto3"] = _boto3_stub
try:
    import lambda_function
finally:
    if _previous_boto3 is None:
        del sys.modules["boto3"]
    else:
        sys.modules["boto3"] = _previous_boto3

import rail_client


def test_trains_between_normalizes_and_caches_provider_results(monkeypatch):
    rail_client._TRAIN_BETWEEN_CACHE.clear()
    monkeypatch.setattr(rail_client, "RAIL_API_KEY", "test-key")
    calls = []

    def fake_fetch(url):
        calls.append(url)
        return {
            "success": True,
            "data": {
                "trains": [
                    {
                        "trainNumber": "12345",
                        "trainName": "Sample Express",
                        "departureTime": "08:15",
                        "arrivalTime": "13:40",
                        "liveStatus": "On time",
                    }
                ]
            },
        }

    monkeypatch.setattr(rail_client, "_fetch_json", fake_fetch)
    first = rail_client.fetch_railradar_trains_between("HWH", "NDLS", "2026-12-20")
    second = rail_client.fetch_railradar_trains_between("HWH", "NDLS", "2026-12-20")

    assert first["trains"] == [
        {
            "train_number": "12345",
            "train_name": "Sample Express",
            "departs": "08:15",
            "arrives": "13:40",
            "live_status": "On time",
        }
    ]
    assert second == first
    assert len(calls) == 1
    assert calls[0] == "https://api.railradar.in/v1/trains/between/HWH/NDLS?date=2026-12-20&live=true"


def test_trains_between_rate_limit_is_cached_as_manual_fallback(monkeypatch):
    rail_client._TRAIN_BETWEEN_CACHE.clear()
    monkeypatch.setattr(rail_client, "RAIL_API_KEY", "test-key")
    calls = []

    def rate_limited(url):
        calls.append(url)
        raise urllib.error.HTTPError(url, 429, "Too Many Requests", {}, None)

    monkeypatch.setattr(rail_client, "_fetch_json", rate_limited)
    first = rail_client.fetch_railradar_trains_between("HWH", "NDLS", "2026-12-20")
    second = rail_client.fetch_railradar_trains_between("HWH", "NDLS", "2026-12-20")

    assert first["trains"] == []
    assert "rate limit" in first["message"].lower()
    assert second == first
    assert len(calls) == 1


def test_trains_between_route_uses_query_parameters_and_cors(monkeypatch):
    captured = {}

    def fake_fetch(from_code, to_code, date):
        captured.update(from_code=from_code, to_code=to_code, date=date)
        return {"trains": [], "source": "railradar_live", "message": "No trains found."}

    monkeypatch.setattr(lambda_function, "fetch_railradar_trains_between", fake_fetch)
    result = lambda_function.lambda_handler(
        {
            "rawPath": "/trains/between",
            "rawQueryString": "from=hwh&to=ndls&date=2026-12-21",
            "queryStringParameters": {"from": "hwh", "to": "ndls", "date": "2026-12-21"},
            "requestContext": {"http": {"method": "GET"}},
        },
        None,
    )

    assert result["statusCode"] == 200
    assert result["headers"] == lambda_function.CORS_HEADERS
    assert captured == {"from_code": "HWH", "to_code": "NDLS", "date": "2026-12-21"}
    assert json.loads(result["body"])["trains"] == []


def test_trains_between_route_rejects_bad_station_codes(monkeypatch):
    monkeypatch.setattr(
        lambda_function,
        "fetch_railradar_trains_between",
        lambda *_args: (_ for _ in ()).throw(AssertionError("provider must not be called")),
    )
    result = lambda_function.lambda_handler(
        {
            "rawPath": "/trains/between",
            "rawQueryString": "from=not-a-code&to=NDLS",
            "queryStringParameters": {"from": "not-a-code", "to": "NDLS"},
            "requestContext": {"http": {"method": "GET"}},
        },
        None,
    )

    assert result["statusCode"] == 400
    assert "station codes" in json.loads(result["body"])["error"].lower()


def test_trains_between_defaults_to_asia_kolkata_today(monkeypatch):
    captured = {}
    monkeypatch.setattr(lambda_function, "_india_today", lambda: "2026-12-22")
    monkeypatch.setattr(
        lambda_function,
        "fetch_railradar_trains_between",
        lambda from_code, to_code, date: captured.update(
            from_code=from_code, to_code=to_code, date=date
        ) or {"trains": [], "source": "stored_fallback", "message": "Manual entry available."},
    )

    result = lambda_function.handle_trains_between({"from": "hwh", "to": "ndls"})

    assert result["statusCode"] == 200
    assert captured == {"from_code": "HWH", "to_code": "NDLS", "date": "2026-12-22"}


def test_railradar_key_is_only_sent_as_bearer_header(monkeypatch):
    monkeypatch.setattr(rail_client, "RAIL_API_KEY", "server-only-test-key")
    requests = []

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def read(self):
            return b"{}"

    def fake_urlopen(request, timeout):
        requests.append((request, timeout))
        return FakeResponse()

    monkeypatch.setattr(urllib.request, "urlopen", fake_urlopen)
    rail_client._fetch_json("https://api.railradar.in/v1/trains/between/HWH/NDLS")

    request, timeout = requests[0]
    assert request.get_header("Authorization") == "Bearer server-only-test-key"
    assert "server-only-test-key" not in request.full_url
    assert timeout == 6