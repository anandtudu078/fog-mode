import os
import time
from decimal import Decimal
from typing import Any

TABLE_NAME = os.environ.get("TABLE_NAME") or "fog_trips"
_table: Any = None


def _get_table() -> Any:
    global _table
    if _table is None:
        import boto3

        table_name = os.environ.get("TABLE_NAME") or TABLE_NAME
        _table = boto3.resource("dynamodb").Table(table_name)
    return _table


def _to_dynamodb_value(value: Any) -> Any:
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {key: _to_dynamodb_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_to_dynamodb_value(item) for item in value]
    if isinstance(value, tuple):
        return tuple(_to_dynamodb_value(item) for item in value)
    if isinstance(value, set):
        return {_to_dynamodb_value(item) for item in value}
    return value


def _put_item(item: dict[str, Any]) -> None:
    _get_table().put_item(Item=_to_dynamodb_value(item))


def _update_item(**parameters: Any) -> None:
    _get_table().update_item(**_to_dynamodb_value(parameters))


def save_trip(trip: dict[str, Any]) -> None:
    _put_item(trip)


def get_trip(trip_id: str) -> dict[str, Any] | None:
    result = _get_table().get_item(Key={"trip_id": trip_id})
    return result.get("Item")


def update_trip_status(
    trip_id: str,
    status: str,
    margin_min: int | float,
    leg1_delay_min: int | None = None,
    last_ping_age_min: int | None = None,
    fog_density: str | None = None,
    traveler_profile: str | None = None,
    traveler_type: str | None = None,
    remaining_distance_km: int | Decimal | None = None,
) -> None:
    values: dict[str, Any] = {":status": status, ":margin": Decimal(str(margin_min))}
    updates = ["#s = :status", "margin_min = :margin"]
    names = {"#s": "status"}
    optional_values = (
        ("leg1_delay_min", leg1_delay_min, ":delay"),
        ("last_ping_age_min", last_ping_age_min, ":ping"),
        ("fog_density", fog_density, ":fog"),
        ("traveler_profile", traveler_profile, ":profile"),
        ("traveler_type", traveler_type, ":traveler_type"),
        ("remaining_distance_km", remaining_distance_km, ":distance"),
    )
    for attribute, value, token in optional_values:
        if value is not None:
            updates.append(f"{attribute} = {token}")
            values[token] = value

    _update_item(
        Key={"trip_id": trip_id},
        UpdateExpression="SET " + ", ".join(updates),
        ExpressionAttributeNames=names,
        ExpressionAttributeValues=values,
    )


def stop_trip(trip_id: str) -> None:
    _update_item(
        Key={"trip_id": trip_id},
        UpdateExpression="SET #active = :active, #s = :status, last_alert_state = :status",
        ExpressionAttributeNames={"#active": "active", "#s": "status"},
        ExpressionAttributeValues={":active": False, ":status": "STOPPED"},
    )


def update_alert_state(
    trip_id: str,
    last_alert_state: str,
    alert_email_status: str,
    alert_email_subscription_status: str,
) -> None:
    _update_item(
        Key={"trip_id": trip_id},
        UpdateExpression=(
            "SET last_alert_state = :state, "
            "alert_email_status = :email_status, "
            "alert_email_subscription_status = :subscription_status"
        ),
        ExpressionAttributeValues={
            ":state": last_alert_state,
            ":email_status": alert_email_status,
            ":subscription_status": alert_email_subscription_status,
        },
    )


def scan_all_trips() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    scan_args: dict[str, Any] = {}
    while True:
        result = _get_table().scan(**scan_args)
        items.extend(result.get("Items", []))
        last_key = result.get("LastEvaluatedKey")
        if not last_key:
            break
        scan_args["ExclusiveStartKey"] = last_key
    return items


def _decimal(value: Any) -> Decimal:
    return Decimal(str(value))


def _update_aggregate(
    trip_id: str,
    averages: dict[str, Decimal],
    counters: dict[str, Decimal],
) -> None:
    for _ in range(10):
        current = _get_table().get_item(
            Key={"trip_id": trip_id},
            ConsistentRead=True,
        ).get("Item", {})
        sample_count = int(current.get("sample_count", 0))
        next_count = sample_count + 1
        names = {
            "#samples": "sample_count",
            "#updated": "last_updated",
        }
        values: dict[str, Any] = {
            ":new_samples": next_count,
            ":updated": int(time.time()),
            ":zero": Decimal(0),
        }
        updates = ["#samples = :new_samples", "#updated = :updated"]

        for index, (attribute, observation) in enumerate(averages.items()):
            name_token = f"#average{index}"
            value_token = f":average{index}"
            old_average = _decimal(current.get(attribute, observation))
            new_average = (
                old_average * sample_count + observation
            ) / next_count
            names[name_token] = attribute
            values[value_token] = new_average
            updates.append(f"{name_token} = {value_token}")

        for index, (attribute, increment) in enumerate(counters.items()):
            name_token = f"#counter{index}"
            value_token = f":counter{index}"
            names[name_token] = attribute
            values[value_token] = increment
            updates.append(
                f"{name_token} = if_not_exists({name_token}, :zero) + {value_token}"
            )

        if sample_count == 0:
            condition = "attribute_not_exists(#samples)"
        else:
            condition = "#samples = :expected_samples"
            values[":expected_samples"] = sample_count

        try:
            _update_item(
                Key={"trip_id": trip_id},
                UpdateExpression="SET " + ", ".join(updates),
                ConditionExpression=condition,
                ExpressionAttributeNames=names,
                ExpressionAttributeValues=values,
            )
            return
        except Exception as error:
            response = getattr(error, "response", {})
            error_info = response.get("Error", {}) if isinstance(response, dict) else {}
            if error_info.get("Code") != "ConditionalCheckFailedException":
                raise

    raise RuntimeError(f"Could not update historical aggregate {trip_id}.")


def record_feedback(
    train_number: str,
    junction: str,
    actual_delay_min: int | float,
    recovered_min: int | float,
    walk_time_min: int | float,
    crowd_level: str,
    day_type: str,
    made_connection: bool,
) -> None:
    zero = Decimal(0)
    one = Decimal(1)
    actual_delay = _decimal(actual_delay_min)
    recovered = _decimal(recovered_min)
    walk_time = _decimal(walk_time_min)
    made = one if made_connection else zero

    _update_aggregate(
        f"hist#{train_number}#{junction}",
        {
            "avg_delay_min": actual_delay,
            "avg_recovered_min": recovered,
        },
        {
            "made_connection_count": made,
            f"{day_type}_count": one,
        },
    )

    _update_aggregate(
        f"crowd#{junction}",
        {"avg_walk_time_min": walk_time},
        {f"{crowd_level.lower()}_count": one},
    )


def load_historical_context(train_number: str, junction: str) -> dict[str, Any]:
    history = get_trip(f"hist#{train_number}#{junction}") or {}
    crowd = get_trip(f"crowd#{junction}") or {}
    return {"history": history, "crowd": crowd}
