import importlib
import os
from pathlib import Path
import subprocess
import sys


def _fresh_lambda_module(monkeypatch):
    for module_name in (
        "backend.handler",
        "backend.lambda_function",
        "backend.repository",
        "backend.decision_engine",
        "backend.decision",
    ):
        sys.modules.pop(module_name, None)
    monkeypatch.delenv("TABLE_NAME", raising=False)
    monkeypatch.setitem(sys.modules, "boto3", None)
    return importlib.import_module("backend.lambda_function")


def test_runtime_modules_import_without_aws_sdk_or_table_environment(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    handler = importlib.import_module("backend.handler")
    decision_engine = importlib.import_module("backend.decision_engine")

    assert callable(lambda_function.lambda_handler)
    assert handler.lambda_handler is lambda_function.lambda_handler
    assert callable(decision_engine.evaluate_trip)


def test_history_catalogs_load_from_any_working_directory(monkeypatch, tmp_path):
    decision = importlib.import_module("backend.decision")
    decision.load_historical_profiles.cache_clear()
    decision.load_history_priors.cache_clear()
    monkeypatch.chdir(tmp_path)

    assert decision.load_historical_profiles()["trains"]
    assert decision.load_history_priors()["arrival_buckets"]


def test_lambda_package_imports_from_another_working_directory(tmp_path):
    repository_root = Path(__file__).resolve().parents[1]
    environment = os.environ.copy()
    environment.pop("TABLE_NAME", None)
    existing_python_path = environment.get("PYTHONPATH")
    environment["PYTHONPATH"] = os.pathsep.join(
        part for part in (str(repository_root), existing_python_path) if part
    )
    code = (
        "import sys; sys.modules['boto3'] = None; "
        "import backend.handler, backend.lambda_function, backend.decision_engine; "
        "from backend.decision import load_historical_profiles, load_history_priors; "
        "assert load_historical_profiles()['trains']; "
        "assert load_history_priors()['arrival_buckets']"
    )

    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=tmp_path,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr


def test_malformed_http_json_returns_cors_400(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    result = lambda_function.lambda_handler(
        {
            "requestContext": {"http": {"method": "POST"}},
            "rawPath": "/trip",
            "body": "{",
        },
        None,
    )

    assert result["statusCode"] == 400
    assert result["headers"]["Access-Control-Allow-Origin"] == "*"


def test_non_object_post_body_returns_400(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    result = lambda_function.lambda_handler(
        {
            "requestContext": {"http": {"method": "POST"}},
            "rawPath": "/stop-trip",
            "body": "[]",
        },
        None,
    )

    assert result["statusCode"] == 400


def test_invalid_trip_times_return_400_before_side_effects(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    monkeypatch.setattr(lambda_function, "ensure_email_subscription", lambda *_: "pending_confirmation")
    monkeypatch.setattr(lambda_function, "_evaluate_with_weather", lambda *_args, **_kwargs: ({"status": "GREEN", "margin_min": 60}, {}))
    monkeypatch.setattr(lambda_function, "_historical_fields", lambda _evaluation: {})
    monkeypatch.setattr(lambda_function, "save_trip", lambda _trip: None)
    monkeypatch.setattr(lambda_function, "_dispatch_and_store_alerts", lambda *_args: False)

    result = lambda_function.handle_create_trip(
        {
            "alert_email": "traveler@example.com",
            "leg1_arr": "25:61",
            "leg2_dep": "11:30",
        }
    )

    assert result["statusCode"] == 400


def test_unknown_trip_traveler_profile_returns_400_before_subscription(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    monkeypatch.setattr(
        lambda_function,
        "ensure_email_subscription",
        lambda *_args: (_ for _ in ()).throw(AssertionError("must validate first")),
    )

    result = lambda_function.handle_create_trip(
        {"alert_email": "traveler@example.com", "traveler_profile": "unknown"}
    )

    assert result["statusCode"] == 400


def test_invalid_simulator_values_return_400(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    trip = {
        "trip_id": "trip-1",
        "status": "GREEN",
        "last_alert_state": "GREEN",
        "leg1_delay_min": 0,
        "last_ping_age_min": 0,
        "fog_density": "dense",
        "traveler_profile": "solo",
        "traveler_type": "solo",
    }
    monkeypatch.setattr(lambda_function, "get_trip", lambda _trip_id: dict(trip))

    result = lambda_function.handle_simulate_delay(
        {"trip_id": "trip-1", "leg1_delay_min": "not-a-number"}
    )

    assert result["statusCode"] == 400


def test_trains_between_rejects_self_loop(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    monkeypatch.setattr(
        lambda_function,
        "fetch_railradar_trains_between",
        lambda *_args: {"trains": []},
    )

    result = lambda_function.handle_trains_between({"from": "HWH", "to": "HWH"})

    assert result["statusCode"] == 400


def test_status_rejects_a_blank_trip_id(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    result = lambda_function.lambda_handler(
        {
            "requestContext": {"http": {"method": "GET"}},
            "rawPath": "/status",
            "queryStringParameters": {"trip_id": "   "},
        },
        None,
    )

    assert result["statusCode"] == 400


def test_malformed_request_context_does_not_raise(monkeypatch):
    lambda_function = _fresh_lambda_module(monkeypatch)
    result = lambda_function.lambda_handler(
        {"requestContext": [], "rawPath": "/unknown"}, None
    )

    assert result["statusCode"] == 404