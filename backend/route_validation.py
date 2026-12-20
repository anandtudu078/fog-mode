import re
from collections.abc import Mapping
from typing import Any


def _station_identity(value: Any) -> str:
    station = re.sub(r"\s+", " ", str(value or "").strip()).upper()
    code = re.search(r"\(([A-Z0-9]{2,6})\)\s*$", station)
    return code.group(1) if code else station


def _train_identity(value: Any) -> str:
    train = re.sub(r"\s+", " ", str(value or "").strip()).upper()
    number = re.search(r"(?<!\d)(\d{4,6})(?!\d)", train)
    return f"NUMBER:{number.group(1)}" if number else f"NAME:{train}"


def validate_route(body: Mapping[str, Any]) -> str | None:
    route_legs = body.get("route_legs")
    if route_legs is not None and not isinstance(route_legs, list):
        return "route_legs must be a list of journey legs."
    if route_legs == []:
        return "route_legs must include at least one journey leg."

    legs: list[Mapping[str, Any]] = []
    if route_legs is not None:
        for index, leg in enumerate(route_legs):
            if not isinstance(leg, Mapping):
                return f"Leg {index + 1} must include station and train details."
            if not str(leg.get("from", "")).strip() or not str(leg.get("to", "")).strip():
                return f"Leg {index + 1} must include both a starting station and destination."
            legs.append(leg)
    else:
        for index in (1, 2):
            from_station = body.get(f"leg{index}_from")
            to_station = body.get(f"leg{index}_to")
            if from_station is not None or to_station is not None:
                legs.append({
                    "from": from_station,
                    "to": to_station,
                    "train_number": body.get(f"leg{index}_train", ""),
                })

    visited_stations: dict[str, int] = {}
    for index, leg in enumerate(legs):
        from_station = _station_identity(leg.get("from"))
        to_station = _station_identity(leg.get("to"))
        if not from_station or not to_station:
            continue
        if from_station == to_station:
            return f"Leg {index + 1} origin and destination must be different stations."
        if index > 0:
            previous_destination = _station_identity(legs[index - 1].get("to"))
            if previous_destination and from_station != previous_destination:
                return f"Leg {index + 1} must start at the previous leg’s destination."
        if index == 0:
            visited_stations[from_station] = index
        if to_station in visited_stations:
            return f"Leg {index + 1} repeats a station already used in this journey."
        visited_stations[to_station] = index

    train_values = (
        [leg.get("train_number", leg.get("train", "")) for leg in legs]
        if route_legs is not None
        else [body.get("leg1_train", ""), body.get("leg2_train", "")]
    )
    seen_trains: dict[str, int] = {}
    for index, value in enumerate(train_values):
        identity = _train_identity(value)
        if identity == "NAME:":
            continue
        if identity in seen_trains:
            return f"Train {str(value).strip()} is selected more than once in this journey."
        seen_trains[identity] = index

    transfer_train_ids = [
        _train_identity(body.get("leg1_train", "")),
        _train_identity(body.get("leg2_train", "")),
    ]
    if transfer_train_ids[0] != "NAME:" and transfer_train_ids[0] == transfer_train_ids[1]:
        return "The two connecting trains must be different."

    return None