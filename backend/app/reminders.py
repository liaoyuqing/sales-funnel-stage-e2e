"""阶段超时提醒任务：扫描超时商机，写入 outbox（幂等）。"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import clock
from .models import Opportunity, OutboxMessage, new_id
from .stage_engine import deadline_of, is_overdue, sla_days, stage_label

REMINDER_TEMPLATE = "sales_stage_overdue"
OPS_ROLE = "运营主管"


def run(session: Session, at: datetime) -> dict:
    """扫描全部未删除商机；同一 (商机, 阶段, 进入时间) 只产生一条提醒。

    幂等由 notify_outbox.dedupe_key 唯一索引保证，重复执行只会累加 duplicates。
    """
    created = 0
    duplicates = 0
    scanned = 0

    opportunities = session.scalars(
        select(Opportunity).where(Opportunity.deleted_at.is_(None))
    ).all()

    for opportunity in opportunities:
        if sla_days(opportunity.stage) is None:
            continue
        if not is_overdue(opportunity.stage, opportunity.stage_entered_at, at):
            continue
        scanned += 1
        deadline = deadline_of(opportunity.stage, opportunity.stage_entered_at)
        dedupe_key = (
            f"{opportunity.id}:{opportunity.stage}:"
            f"{opportunity.stage_entered_at.replace(microsecond=0).isoformat()}"
        )
        if session.scalar(select(OutboxMessage.id).where(OutboxMessage.dedupe_key == dedupe_key)):
            duplicates += 1
            continue

        overdue_seconds = int((at - deadline).total_seconds())
        message = OutboxMessage(
            id=new_id(),
            org_id=opportunity.org_id,
            channel="internal",
            template=REMINDER_TEMPLATE,
            recipient_role=OPS_ROLE,
            recipient_name=OPS_ROLE,
            opportunity_id=opportunity.id,
            dedupe_key=dedupe_key,
            status="pending",
            payload={
                "opportunity_title": opportunity.title,
                "stage": opportunity.stage,
                "stage_label": stage_label(opportunity.stage),
                "owner_name": opportunity.owner_name,
                "deadline_at": clock.isoformat(deadline),
                "overdue_seconds": overdue_seconds,
            },
            created_at=at,
        )
        try:
            with session.begin_nested():
                session.add(message)
                session.flush()
            created += 1
        except IntegrityError:
            duplicates += 1

    session.commit()
    return {
        "scanned": scanned,
        "created": created,
        "duplicates": duplicates,
        "now": clock.isoformat(at),
    }
