import importlib
import sys
from decimal import Decimal
from types import ModuleType, SimpleNamespace

import pytest


class FakeTable:
    def __init__(self):
        self.put_calls = []
        self.update_calls = []

    def put_item(self, **parameters):
        self.put_calls.append(parameters)

    def update_item(self, **parameters):
        self.update_calls.append(parameters)

    def get_item(self, **_parameters):
        return {"Item": {}}


@pytest.fixture
def repository_module(monkeypatch):
    table = FakeTable()
    monkeypatch.setenv("TABLE_NAME", "fog_trips_test")
    boto3_stub = ModuleType("boto3")
    boto3_stub.resource = lambda *_args, **_kwargs: SimpleNamespace(
        Table=lambda *_table_args: table
    )
    monkeypatch.setitem(sys.modules, "boto3", boto3_stub)

    repository = importlib.import_module("repository")
    monkeypatch.setattr(repository, "_table", table)
    return repository, table


def _contains_float(value):
    if isinstance(value, float):
        return True
    if isinstance(value, dict):
        return any(_contains_float(item) for item in value.values())
    if isinstance(value, (list, tuple, set)):
        return any(_contains_float(item) for item in value)
    return False


def test_all_dynamodb_writes_recursively_convert_floats(repository_module):
    repository, table = repository_module

    repository.save_trip({
        "trip_id": "trip-1",
        "margin": 7.5,
        "nested": {"values": [1.25, {"ratio": 0.5}]},
        "tuple": (2.75,),
        "set": {3.5},
    })
    repository.update_trip_status(
        "trip-1", "AMBER", 4.5, leg1_delay_min=2, remaining_distance_km=13.25
    )
    repository.stop_trip("trip-1")
    repository.update_alert_state("trip-1", "AMBER", "sent", "subscribed")
    repository.record_feedback(
        "12301", "HWH", 12.5, 3.25, 8.5, "busy", "weekday", True
    )

    saved_item = table.put_calls[0]["Item"]
    assert saved_item["margin"] == Decimal("7.5")
    assert saved_item["nested"]["values"][1]["ratio"] == Decimal("0.5")
    assert saved_item["tuple"] == (Decimal("2.75"),)
    assert saved_item["set"] == {Decimal("3.5")}
    assert not _contains_float(table.put_calls)
    assert not _contains_float(table.update_calls)
    assert table.update_calls[0]["ExpressionAttributeValues"][":margin"] == Decimal("4.5")
    assert table.update_calls[0]["ExpressionAttributeValues"][":distance"] == Decimal("13.25")
    alert_update = table.update_calls[-1]
    assert "alert_phone_status" not in alert_update["UpdateExpression"]
    assert ":phone_status" not in alert_update["ExpressionAttributeValues"]
