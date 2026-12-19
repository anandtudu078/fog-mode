import os
import re
from typing import Any, Mapping


SNS_TOPIC_ARN = os.environ.get("SNS_TOPIC_ARN")
_sns = None


def _sns_client():
    global _sns
    if _sns is None:
        import boto3

        _sns = boto3.client("sns")
    return _sns


def _topic_arn() -> str | None:
    return os.environ.get("SNS_TOPIC_ARN") or SNS_TOPIC_ARN


def normalize_email(value: Any) -> str | None:
    """Return a trimmed, lowercase email address, or None when invalid/empty."""
    if not isinstance(value, str):
        return None
    email = value.strip().lower()
    if len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        return None
    return email


def normalize_phone_e164(value: Any) -> str | None:
    """Normalize common Indian mobile formats and valid international numbers."""
    if not isinstance(value, str):
        return None
    phone = value.strip()
    if not phone:
        return None
    if re.search(r"[^\d+().\-\s]", phone) or phone.count("+") > 1:
        return None
    if "+" in phone and not phone.lstrip().startswith("+"):
        return None

    digits = re.sub(r"\D", "", phone)
    if len(digits) == 10 and digits[0] in "6789":
        digits = "91" + digits
    elif len(digits) == 11 and digits.startswith("0") and digits[1] in "6789":
        digits = "91" + digits[1:]
    elif len(digits) == 12 and digits.startswith("91") and digits[2] in "6789":
        pass
    elif not phone.startswith("+") or not 8 <= len(digits) <= 15 or digits[0] == "0":
        return None
    return f"+{digits}"


def mask_email(value: Any) -> str | None:
    email = normalize_email(value)
    if not email:
        return None
    _, domain = email.split("@", 1)
    return f"{email[0]}***@{domain}"


def mask_phone(value: Any) -> str | None:
    phone = normalize_phone_e164(value)
    if not phone:
        return None
    digits = phone[1:]
    if phone.startswith("+91") and len(digits) == 12:
        return f"+91******{digits[-4:]}"
    return f"+{'*' * max(4, len(digits) - 4)}{digits[-4:]}"


def ensure_email_subscription(email: Any) -> str:
    """Ensure the normalized email is subscribed to the configured SNS topic."""
    normalized = normalize_email(email)
    topic_arn = _topic_arn()
    if not normalized or not topic_arn:
        return "not_configured"

    try:
        client = _sns_client()
        next_token = None
        while True:
            params = {"TopicArn": topic_arn}
            if next_token:
                params["NextToken"] = next_token
            result = client.list_subscriptions_by_topic(**params)
            for subscription in result.get("Subscriptions", []):
                if (
                    str(subscription.get("Protocol", "")).lower() == "email"
                    and str(subscription.get("Endpoint", "")).lower() == normalized
                ):
                    return (
                        "pending_confirmation"
                        if subscription.get("SubscriptionArn") == "PendingConfirmation"
                        else "subscribed"
                    )
            next_token = result.get("NextToken")
            if not next_token:
                break

        result = client.subscribe(
            TopicArn=topic_arn,
            Protocol="email",
            Endpoint=normalized,
            ReturnSubscriptionArn=True,
        )
        return (
            "pending_confirmation"
            if result.get("SubscriptionArn") == "PendingConfirmation"
            else "subscribed"
        )
    except Exception:
        return "failed"


def should_send_alert(old_state: Any, new_state: Any) -> bool:
    """Only alert on a real transition into AMBER/RED, never into/out of STOPPED."""
    old = str(old_state or "").upper()
    new = str(new_state or "").upper()
    return old != new and old != "STOPPED" and new in {"AMBER", "RED"}


def _alert_message(
    trip_id: str,
    old_state: str,
    new_state: str,
    trip: Mapping[str, Any],
    eval_result: Mapping[str, Any],
) -> tuple[str, str]:
    subject = (
        f"Fog Mode {new_state}: Trip {trip_id[:20]} "
        f"({trip.get('junction', 'Junction')})"
    )
    rules_text = "\n".join(
        f"- {rule}" for rule in eval_result.get("ticket_rules", [])
    )
    message = (
        f"Fog Mode Alert — Status changed {old_state} -> {new_state}\n"
        f"Trip ID: {trip_id}\n"
        f"Route: {trip.get('leg1_train', 'Leg 1')} -> "
        f"{trip.get('leg2_train', 'Leg 2')} at "
        f"{trip.get('junction', 'Junction')} ({trip.get('nsg_tier', 'NSG-1')})\n"
        f"Reported Leg 1 Delay: {trip.get('leg1_delay_min', 0)} min | "
        f"Worst-case Buffer: +{eval_result.get('stale_buffer_min', 0)} min\n"
        f"Station Walk Time: {eval_result.get('walk_time_min', 0)} min "
        f"({trip.get('fog_density', 'dense')} fog, "
        f"{trip.get('traveler_profile', 'solo')})\n"
        f"Remaining Margin: {eval_result.get('margin_min', 0)} min\n"
        f"Confidence: {eval_result.get('confidence', 'Low')}\n"
        f"Crowd Forecast: {eval_result.get('crowd_forecast', 'No history yet')}\n"
        f"Historical Samples: {eval_result.get('hist_samples', 0)}\n"
        f"Recovery Outlook: {eval_result.get('recovery_outlook', 'No recovery history yet')}\n\n"
        f"Recommended Action:\n{eval_result.get('action', '')}\n\n"
        f"Indian Railways Ticket Rules:\n{rules_text}\n"
    )
    return subject[:100], message


def _sms_message(
    trip: Mapping[str, Any], new_state: str, eval_result: Mapping[str, Any]
) -> str:
    return (
        f"Fog Mode {new_state}: {trip.get('leg1_train', 'Train')} connection at "
        f"{trip.get('junction', 'junction')}. Margin "
        f"{eval_result.get('margin_min', 0)} min. "
        f"{eval_result.get('action', 'Check your trip status.')}"
    )


def dispatch_transition_alerts(
    trip_id: str,
    old_state: str,
    new_state: str,
    trip: Mapping[str, Any],
    eval_result: Mapping[str, Any],
) -> dict[str, Any]:
    """Dispatch per-trip SNS alerts only when risk enters AMBER or RED."""
    outcome: dict[str, Any] = {
        "email_status": str(trip.get("alert_email_status", "not_configured")),
        "email_subscription_status": str(
            trip.get("alert_email_subscription_status", "not_configured")
        ),
        "phone_status": str(trip.get("alert_phone_status", "not_configured")),
        "sns_alert_sent": False,
    }
    if not should_send_alert(old_state, new_state):
        return outcome

    topic_arn = _topic_arn()
    email = normalize_email(trip.get("alert_email"))
    phone = normalize_phone_e164(trip.get("alert_phone"))
    subject, message = _alert_message(
        trip_id, old_state, new_state, trip, eval_result
    )
    client = None

    if email and topic_arn:
        subscription_status = ensure_email_subscription(email)
        outcome["email_subscription_status"] = subscription_status
        outcome["email_status"] = "failed"
        try:
            client = client or _sns_client()
            client.publish(TopicArn=topic_arn, Subject=subject, Message=message)
            outcome["email_status"] = "sent"
            outcome["sns_alert_sent"] = True
        except Exception:
            outcome["email_status"] = "failed"
    elif email:
        outcome["email_status"] = "not_configured"
        outcome["email_subscription_status"] = "not_configured"
    else:
        outcome["email_status"] = "not_configured"

    if phone and os.environ.get("ENABLE_SMS_ALERTS", "false").strip().lower() == "true":
        outcome["phone_status"] = "failed"
        attributes: dict[str, dict[str, str]] = {}
        if phone.startswith("+91"):
            attributes["AWS.SNS.SMS.SMSType"] = {
                "DataType": "String",
                "StringValue": "Transactional",
            }
            for env_name, attribute_name in (
                ("AWS_MM_SMS_ENTITY_ID", "AWS.MM.SMS.EntityId"),
                ("AWS_MM_SMS_TEMPLATE_ID", "AWS.MM.SMS.TemplateId"),
                ("AWS_SNS_SMS_SENDER_ID", "AWS.SNS.SMS.SenderID"),
            ):
                configured_value = os.environ.get(env_name, "").strip()
                if configured_value:
                    attributes[attribute_name] = {
                        "DataType": "String",
                        "StringValue": configured_value,
                    }
        try:
            client = client or _sns_client()
            params: dict[str, Any] = {
                "PhoneNumber": phone,
                "Message": _sms_message(trip, new_state, eval_result),
            }
            if attributes:
                params["MessageAttributes"] = attributes
            client.publish(**params)
            outcome["phone_status"] = "sent"
            outcome["sns_alert_sent"] = True
        except Exception:
            outcome["phone_status"] = "failed"
    elif phone:
        outcome["phone_status"] = "deferred_dlt_or_sandbox"
    else:
        outcome["phone_status"] = "not_configured"

    return outcome


def maybe_send_sns_alert(
    trip_id: str,
    old_status: str,
    new_status: str,
    trip: Mapping[str, Any],
    eval_result: Mapping[str, Any],
) -> bool:
    """Backward-compatible boolean wrapper for transition alert dispatch."""
    return bool(
        dispatch_transition_alerts(
            trip_id, old_status, new_status, trip, eval_result
        )["sns_alert_sent"]
    )
