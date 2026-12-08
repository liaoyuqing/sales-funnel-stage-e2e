"""阶段引擎与提醒任务的后端测试（真实 HTTP + 真库）。"""
from __future__ import annotations

import pytest

OPP = "/api/sales/opportunities/6f1c2a10-0001-4a00-9000-000000002805"


def move(client, to_stage, reason=None, from_stage=None):
    body = {"to_stage": to_stage}
    if reason is not None:
        body["reason"] = reason
    if from_stage is not None:
        body["from_stage"] = from_stage
    return client.patch(f"{OPP}/stage", json=body)


def advance_clock(client, hours=None, seconds=None):
    payload = {}
    if hours is not None:
        payload["advance_hours"] = hours
    if seconds is not None:
        payload["advance_seconds"] = seconds
    response = client.post("/api/test/clock", json=payload)
    assert response.status_code == 200, response.text
    return response.json()


def history(client):
    response = client.get(f"{OPP}/history")
    assert response.status_code == 200
    return response.json()["items"]


def to_visit(client):
    assert move(client, "contacted").status_code == 200
    assert move(client, "visit").status_code == 200


def test_forward_advance_writes_history_with_exact_dwell(client):
    advance_clock(client, hours=5)
    first = move(client, "contacted")
    assert first.status_code == 200, first.text
    advance_clock(client, hours=3)
    second = move(client, "visit")
    assert second.status_code == 200, second.text

    entries = history(client)
    assert len(entries) == 2
    assert (entries[0]["from_stage"], entries[0]["to_stage"]) == ("new", "contacted")
    assert (entries[1]["from_stage"], entries[1]["to_stage"]) == ("contacted", "visit")
    assert entries[0]["dwell_seconds"] == 5 * 3600
    assert entries[1]["dwell_seconds"] == 3 * 3600
    assert entries[0]["operator_name"] == "顾问 A"
    assert entries[0]["occurred_at"].endswith("Z")
    assert entries[0]["reason"] is None


def test_stage_skip_is_rejected_with_409_and_no_history(client):
    to_visit(client)
    response = move(client, "contract")
    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["code"] == "stage_skip_forbidden"
    assert "方案报价" in detail["message"]
    assert len(history(client)) == 2
    assert client.get(f"{OPP}").json()["opportunity"]["stage"] == "visit"


def test_rollback_without_reason_is_rejected_with_422(client):
    to_visit(client)
    assert move(client, "contacted").status_code == 422
    assert move(client, "contacted", reason="   ").status_code == 422
    assert move(client, "contacted").json()["detail"]["code"] == "rollback_reason_required"
    assert len(history(client)) == 2
    assert client.get(f"{OPP}").json()["opportunity"]["stage"] == "visit"


def test_rollback_with_reason_is_recorded(client):
    to_visit(client)
    advance_clock(client, seconds=90)
    response = move(client, "contacted", reason="客户改期，先回到已联系跟进")
    assert response.status_code == 200, response.text
    entry = response.json()["history"]
    assert (entry["from_stage"], entry["to_stage"]) == ("visit", "contacted")
    assert entry["reason"] == "客户改期，先回到已联系跟进"
    assert entry["dwell_seconds"] == 90
    assert len(history(client)) == 3


def test_reminder_outbox_is_exactly_one_and_idempotent(client):
    to_visit(client)
    advance_clock(client, hours=7 * 24 + 1)  # 预约参观时限 7 天 + 1 小时
    first = client.post("/api/sales/reminders/run").json()
    assert first["created"] == 1
    outbox = client.get("/api/test/outbox").json()
    assert outbox["total"] == 1
    message = outbox["items"][0]
    assert message["recipient_role"] == "运营主管"
    assert message["recipient_name"] == "运营主管"
    assert message["template"] == "sales_stage_overdue"
    assert message["status"] == "pending"

    second = client.post("/api/sales/reminders/run").json()
    assert second["created"] == 0
    assert second["duplicates"] == 1
    assert client.get("/api/test/outbox").json()["total"] == 1


def test_waterfall_stage_matches_board(client):
    to_visit(client)
    funnel_stage = client.get("/api/sales/funnel").json()["cards"][0]["stage"]
    waterfall = client.get("/api/sales/opportunities/waterfall").json()["items"]
    assert waterfall[0]["stage"] == funnel_stage == "visit"

    assert move(client, "contacted", reason="客户临时改期").status_code == 200
    funnel_stage = client.get("/api/sales/funnel").json()["cards"][0]["stage"]
    waterfall = client.get("/api/sales/opportunities/waterfall").json()["items"]
    assert waterfall[0]["stage"] == funnel_stage == "contacted"


def test_stale_from_stage_returns_409(client):
    response = move(client, "contacted", from_stage="visit")
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "stage_conflict"
    assert len(history(client)) == 0


@pytest.mark.parametrize("to_stage", ["unknown", "contract"])
def test_invalid_targets_do_not_write_history(client, to_stage):
    response = move(client, to_stage)
    assert response.status_code in (409, 422)
    assert len(history(client)) == 0
