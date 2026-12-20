import alerts


class FakeSNS:
    def __init__(self, subscriptions=None):
        self.subscriptions = subscriptions or []
        self.publish_calls = []
        self.subscribe_calls = []

    def subscribe(self, **params):
        self.subscribe_calls.append(params)
        return {"SubscriptionArn": "PendingConfirmation"}

    def publish(self, **params):
        self.publish_calls.append(params)
        return {"MessageId": "test-message"}


def test_normalize_email_and_phone_e164():
    assert alerts.normalize_email("  Traveler+Fog@Example.COM  ") == (
        "traveler+fog@example.com"
    )
    assert alerts.normalize_email("not-an-email") is None
    assert alerts.normalize_phone_e164("98765 43210") == "+919876543210"
    assert alerts.normalize_phone_e164("+91 (98765) 43210") == "+919876543210"
    assert alerts.normalize_phone_e164("12345") is None


def test_masks_contact_details():
    assert alerts.mask_email("traveler@example.com") == "t***@example.com"
    assert alerts.mask_phone("+919876543210") == "+91******3210"
    assert alerts.mask_email("invalid") is None
    assert alerts.mask_phone("123") is None


def test_should_send_alert_only_for_new_amber_or_red_transition():
    assert alerts.should_send_alert("GREEN", "AMBER")
    assert alerts.should_send_alert("AMBER", "RED")
    assert alerts.should_send_alert("NEW", "RED")
    assert not alerts.should_send_alert("AMBER", "AMBER")
    assert not alerts.should_send_alert("RED", "GREEN")
    assert not alerts.should_send_alert("RED", "STOPPED")
    assert not alerts.should_send_alert("STOPPED", "RED")


def test_email_subscription_and_topic_dispatch(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", "arn:aws:sns:ap-south-1:123:fog")
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)

    result = alerts.dispatch_transition_alerts(
        "trip-1",
        "GREEN",
        "AMBER",
        {"alert_email": "Traveler@Example.com", "junction": "NDLS"},
        {"margin_min": 4, "action": "Prepare a backup."},
    )

    assert result["email_status"] == "sent"
    assert result["email_subscription_status"] == "pending_confirmation"
    assert result["sns_alert_sent"] is True
    assert sns.subscribe_calls[0]["Endpoint"] == "traveler@example.com"
    assert sns.subscribe_calls[0]["Attributes"] == {
        "FilterPolicy": '{"trip_id": ["trip-1"]}',
        "FilterPolicyScope": "MessageAttributes",
    }
    assert sns.publish_calls[0]["TopicArn"].endswith(":fog")
    assert sns.publish_calls[0]["MessageAttributes"] == {
        "trip_id": {"DataType": "String", "StringValue": "trip-1"}
    }
    assert "Traveler@Example.com" not in sns.publish_calls[0]["Message"]


def test_email_subscription_failure_is_logged_and_nonfatal(monkeypatch, caplog):
    class FailedSNS(FakeSNS):
        def subscribe(self, **params):
            self.subscribe_calls.append(params)
            raise RuntimeError("temporary SNS failure")

    sns = FailedSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", "arn:aws:sns:ap-south-1:123:fog")
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)

    assert alerts.ensure_email_subscription("Traveler@Example.com", "trip-2") == "failed"
    assert "trip-2" in caplog.text
    assert "Traveler@Example.com" not in caplog.text
    assert len(sns.subscribe_calls) == 1


def test_blank_and_invalid_email_skip_sns_subscription(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", "arn:aws:sns:ap-south-1:123:fog")
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)

    assert alerts.ensure_email_subscription("  ", "trip-empty") == "not_configured"
    assert alerts.ensure_email_subscription("invalid-email", "trip-invalid") == "not_configured"
    assert sns.subscribe_calls == []


def test_sms_is_deferred_when_feature_flag_is_disabled(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", None)
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)
    monkeypatch.setenv("ENABLE_SMS_ALERTS", "false")

    result = alerts.dispatch_transition_alerts(
        "trip-2",
        "GREEN",
        "RED",
        {"alert_phone": "+919876543210", "junction": "NDLS"},
        {"margin_min": -3, "action": "Check your backup."},
    )

    assert result["phone_status"] == "deferred_dlt_or_sandbox"
    assert result["sns_alert_sent"] is False
    assert sns.publish_calls == []


def test_indian_sms_uses_transactional_and_configured_dlt_attributes(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", None)
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)
    monkeypatch.setenv("ENABLE_SMS_ALERTS", "true")
    monkeypatch.setenv("AWS_MM_SMS_ENTITY_ID", "entity")
    monkeypatch.setenv("AWS_MM_SMS_TEMPLATE_ID", "template")
    monkeypatch.setenv("AWS_SNS_SMS_SENDER_ID", "FOGMODE")

    result = alerts.dispatch_transition_alerts(
        "trip-3",
        "GREEN",
        "AMBER",
        {"alert_phone": "9876543210", "junction": "NDLS"},
        {"margin_min": 7, "action": "Prepare a backup."},
    )

    assert result["phone_status"] == "sent"
    assert result["sns_alert_sent"] is True
    call = sns.publish_calls[0]
    assert call["PhoneNumber"] == "+919876543210"
    attributes = call["MessageAttributes"]
    assert attributes["trip_id"]["StringValue"] == "trip-3"
    assert attributes["AWS.SNS.SMS.SMSType"]["StringValue"] == "Transactional"
    assert attributes["AWS.MM.SMS.EntityId"]["StringValue"] == "entity"
    assert attributes["AWS.MM.SMS.TemplateId"]["StringValue"] == "template"
    assert attributes["AWS.SNS.SMS.SenderID"]["StringValue"] == "FOGMODE"


def test_duplicate_or_stopped_states_never_dispatch(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", "arn:aws:sns:ap-south-1:123:fog")
    monkeypatch.setenv("ENABLE_SMS_ALERTS", "true")
    trip = {
        "alert_email": "traveler@example.com",
        "alert_phone": "+919876543210",
    }

    duplicate = alerts.dispatch_transition_alerts("trip", "AMBER", "AMBER", trip, {})
    stopped = alerts.dispatch_transition_alerts("trip", "RED", "STOPPED", trip, {})

    assert duplicate["sns_alert_sent"] is False
    assert stopped["sns_alert_sent"] is False
    assert sns.publish_calls == []
    assert sns.subscribe_calls == []