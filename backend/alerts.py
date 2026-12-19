import os
from typing import Any, Mapping

import boto3


SNS_TOPIC_ARN = os.environ["SNS_TOPIC_ARN"]
_sns = boto3.client("sns")


def maybe_send_sns_alert(
    trip_id: str,
    old_status: str,
    new_status: str,
    trip: Mapping[str, Any],
    eval_result: Mapping[str, Any],
) -> bool:
    """Publish only when status changes and enters AMBER or RED."""
    if old_status == new_status or new_status not in ("AMBER", "RED"):
        return False

    subject = (
        f"Fog Mode {new_status}: Trip {trip_id[:20]} "
        f"({trip.get('junction', 'Junction')})"
    )
    rules_text = "\n".join(f"- {rule}" for rule in eval_result["ticket_rules"])
    message = (
        f"Fog Mode Alert — Status changed {old_status} -> {new_status}\n"
        f"Trip ID: {trip_id}\n"
        f"Route: {trip.get('leg1_train', 'Leg 1')} -> "
        f"{trip.get('leg2_train', 'Leg 2')} at "
        f"{trip.get('junction', 'Junction')} ({trip.get('nsg_tier', 'NSG-1')})\n"
        f"Reported Leg 1 Delay: {trip.get('leg1_delay_min', 0)} min | "
        f"Worst-case Buffer: +{eval_result['stale_buffer_min']} min\n"
        f"Station Walk Time: {eval_result['walk_time_min']} min "
        f"({trip.get('fog_density', 'dense')} fog, "
        f"{trip.get('traveler_profile', 'solo')})\n"
        f"Remaining Margin: {eval_result['margin_min']} min\n"
        f"Confidence: {eval_result.get('confidence', 'Low')}\n"
        f"Crowd Forecast: {eval_result.get('crowd_forecast', 'No history yet')}\n"
        f"Historical Samples: {eval_result.get('hist_samples', 0)}\n"
        f"Recovery Outlook: {eval_result.get('recovery_outlook', 'No recovery history yet')}\n\n"
        f"Recommended Action:\n{eval_result['action']}\n\n"
        f"Indian Railways Ticket Rules:\n{rules_text}\n"
    )

    _sns.publish(
        TopicArn=SNS_TOPIC_ARN,
        Subject=subject[:100],
        Message=message,
    )
    return True
