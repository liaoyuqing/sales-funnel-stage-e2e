"""统一的序列化出口：看板卡片与瀑布流条目共用同一份阶段字段。"""
from __future__ import annotations

from datetime import datetime

from . import clock
from .models import Opportunity, OutboxMessage, StageHistory
from .stage_engine import deadline_of, is_overdue, sla_days, stage_label


def card(opportunity: Opportunity, at: datetime) -> dict:
    """阶段相关字段只在这里算一次，看板与瀑布流都调用它，保证同源。"""
    return {
        "id": opportunity.id,
        "org_id": opportunity.org_id,
        "site_id": opportunity.site_id,
        "title": opportunity.title,
        "contact_name": opportunity.contact_name,
        "owner_name": opportunity.owner_name,
        "stage": opportunity.stage,
        "stage_name": stage_label(opportunity.stage),
        "stage_sla_days": sla_days(opportunity.stage),
        "stage_entered_at": clock.isoformat(opportunity.stage_entered_at),
        "stage_deadline_at": clock.isoformat(deadline_of(opportunity.stage, opportunity.stage_entered_at)),
        "is_overdue": is_overdue(opportunity.stage, opportunity.stage_entered_at, at),
        "stage_elapsed_seconds": max(0, int((at - opportunity.stage_entered_at).total_seconds())),
        "expected_amount_cents": opportunity.expected_amount_cents,
    }


def history_entry(entry: StageHistory) -> dict:
    return {
        "id": entry.id,
        "opportunity_id": entry.opportunity_id,
        "from_stage": entry.from_stage,
        "from_stage_name": stage_label(entry.from_stage),
        "to_stage": entry.to_stage,
        "to_stage_name": stage_label(entry.to_stage),
        "operator_name": entry.operator_name,
        "occurred_at": clock.isoformat(entry.occurred_at),
        "dwell_seconds": entry.dwell_seconds,
        "reason": entry.reason,
    }


def reminder(message: OutboxMessage) -> dict:
    payload = message.payload or {}
    return {
        "id": message.id,
        "opportunity_id": message.opportunity_id,
        "opportunity_title": payload.get("opportunity_title"),
        "stage": payload.get("stage"),
        "stage_label": payload.get("stage_label"),
        "owner_name": payload.get("owner_name"),
        "deadline_at": payload.get("deadline_at"),
        "overdue_seconds": payload.get("overdue_seconds"),
        "template": message.template,
        "channel": message.channel,
        "recipient_role": message.recipient_role,
        "recipient_name": message.recipient_name,
        "status": message.status,
        "created_at": clock.isoformat(message.created_at),
        "handled_at": clock.isoformat(message.handled_at),
        "handled_by": message.handled_by,
    }
