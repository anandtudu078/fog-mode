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


def test_normalize_email():
    assert alerts.normalize_email("  Traveler+Fog@Example.COM  ") == (
        "traveler+fog@example.com"
    )
    assert alerts.normalize_email("not-an-email") is None


def test_masks_email():
    assert alerts.mask_email("traveler@example.com") == "t***@example.com"
    assert alerts.mask_email("invalid") is None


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
        {
            "alert_email": "Traveler@Example.com",
            "alert_phone": "ignored legacy phone value",
            "junction": "NDLS",
        },
        {"margin_min": 4, "action": "Prepare a backup."},
    )

    assert result["email_status"] == "sent"
    assert result["email_subscription_status"] == "pending_confirmation"
    assert result["sns_alert_sent"] is True
    assert set(result) == {"email_status", "email_subscription_status", "sns_alert_sent"}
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


def test_alert_dispatch_ignores_legacy_phone_and_never_sends_sms(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", "arn:aws:sns:ap-south-1:123:fog")
    monkeypatch.delenv("SNS_TOPIC_ARN", raising=False)
    monkeypatch.setenv("ENABLE_SMS_ALERTS", "true")

    result = alerts.dispatch_transition_alerts(
        "trip-3",
        "GREEN",
        "AMBER",
        {"alert_phone": "9876543210", "junction": "NDLS"},
        {"margin_min": 7, "action": "Prepare a backup."},
    )

    assert result["sns_alert_sent"] is False
    assert "phone_status" not in result
    assert sns.publish_calls == []
    assert sns.subscribe_calls == []


def test_duplicate_or_stopped_states_never_dispatch(monkeypatch):
    sns = FakeSNS()
    monkeypatch.setattr(alerts, "_sns", sns)
    monkeypatch.setattr(alerts, "SNS_TOPIC_ARN", "arn:aws:sns:ap-south-1:123:fog")
    trip = {
        "alert_email": "traveler@example.com",
    }

    duplicate = alerts.dispatch_transition_alerts("trip", "AMBER", "AMBER", trip, {})
    stopped = alerts.dispatch_transition_alerts("trip", "RED", "STOPPED", trip, {})

    assert duplicate["sns_alert_sent"] is False
    assert stopped["sns_alert_sent"] is False
    assert sns.publish_calls == []
    assert sns.subscribe_calls == []