"""招商漏斗接口：看板、瀑布流、阶段推进、提醒。"""
from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from . import reminders as reminder_service
from .db import get_session
from .models import Opportunity, OutboxMessage, StageHistory, new_id
from .serializers import card, history_entry, reminder
from .stage_engine import STAGES, TransitionError, validate_transition

router = APIRouter(prefix="/api/sales", tags=["sales"])


def current_operator(
    x_operator: Annotated[str | None, Header(alias="X-Operator")] = None,
) -> str:
    """S3-SALES 鉴权桩：真实系统从登录态取人，本单用请求头替代。"""
    return (x_operator or "顾问 A").strip() or "顾问 A"


class StagePatch(BaseModel):
    to_stage: str = Field(..., description="目标阶段 key")
    from_stage: str | None = Field(None, description="前端持有的当前阶段，用于并发校验")
    reason: str | None = Field(None, description="回退原因，向前推进可为空")


def get_opportunity(session: Session, opportunity_id: str) -> Opportunity:
    opportunity = session.get(Opportunity, opportunity_id)
    if opportunity is None or opportunity.deleted_at is not None:
        raise HTTPException(status_code=404, detail={"code": "not_found", "message": "商机不存在"})
    return opportunity


@router.get("/stages")
def list_stages() -> dict:
    return {"items": [{"key": s.key, "label": s.label, "sla_days": s.sla_days} for s in STAGES]}


@router.get("/clock")
def read_clock(session: Session = Depends(get_session)) -> dict:
    return {
        "now": clock.isoformat(clock.now(session)),
        "offset_seconds": clock.offset_seconds(session),
    }


@router.get("/funnel")
def funnel(
    owner: str | None = Query(None, description="按负责人过滤，缺省返回全部"),
    session: Session = Depends(get_session),
) -> dict:
    at = clock.now(session)
    stmt = select(Opportunity).where(Opportunity.deleted_at.is_(None))
    if owner:
        stmt = stmt.where(Opportunity.owner_name == owner)
    opportunities = session.scalars(stmt.order_by(Opportunity.created_at)).all()
    return {
        "generated_at": clock.isoformat(at),
        "stages": [{"key": s.key, "label": s.label, "sla_days": s.sla_days} for s in STAGES],
        "cards": [card(o, at) for o in opportunities],
    }


@router.get("/opportunities/waterfall")
def waterfall(
    stage: str | None = Query(None, description="按阶段过滤"),
    session: Session = Depends(get_session),
) -> dict:
    """商机瀑布流：与看板共用 serializers.card()，阶段字段天然一致。"""
    at = clock.now(session)
    stmt = select(Opportunity).where(Opportunity.deleted_at.is_(None))
    if stage:
        stmt = stmt.where(Opportunity.stage == stage)
    opportunities = session.scalars(stmt.order_by(Opportunity.created_at)).all()
    return {
        "generated_at": clock.isoformat(at),
        "total": len(opportunities),
        "items": [{**card(o, at), "waterfall_bucket": o.stage} for o in opportunities],
    }


@router.get("/opportunities/{opportunity_id}")
def detail(opportunity_id: str, session: Session = Depends(get_session)) -> dict:
    at = clock.now(session)
    return {"opportunity": card(get_opportunity(session, opportunity_id), at)}


@router.get("/opportunities/{opportunity_id}/history")
def history(opportunity_id: str, session: Session = Depends(get_session)) -> dict:
    get_opportunity(session, opportunity_id)
    entries = session.scalars(
        select(StageHistory)
        .where(StageHistory.opportunity_id == opportunity_id)
        .order_by(StageHistory.occurred_at, StageHistory.created_at)
    ).all()
    return {"items": [history_entry(e) for e in entries], "total": len(entries)}


@router.patch("/opportunities/{opportunity_id}/stage")
def change_stage(
    opportunity_id: str,
    body: StagePatch,
    session: Session = Depends(get_session),
    operator: str = Depends(current_operator),
) -> dict:
    opportunity = get_opportunity(session, opportunity_id)
    at = clock.now(session)

    if body.from_stage and body.from_stage != opportunity.stage:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "stage_conflict",
                "message": f"阶段已被他人修改，当前为「{opportunity.stage}」",
                "current_stage": opportunity.stage,
            },
        )

    try:
        validate_transition(opportunity.stage, body.to_stage, body.reason)
    except TransitionError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail()) from exc

    dwell_seconds = max(0, int((at - opportunity.stage_entered_at).total_seconds()))
    entry = StageHistory(
        id=new_id(),
        org_id=opportunity.org_id,
        opportunity_id=opportunity.id,
        from_stage=opportunity.stage,
        to_stage=body.to_stage,
        operator_name=operator,
        occurred_at=at,
        dwell_seconds=dwell_seconds,
        reason=(body.reason.strip() if body.reason and body.reason.strip() else None),
        created_at=at,
    )
    opportunity.stage = body.to_stage
    opportunity.stage_entered_at = at
    opportunity.updated_at = at
    session.add(entry)
    session.commit()
    session.refresh(entry)
    return {"opportunity": card(opportunity, at), "history": history_entry(entry)}


@router.get("/reminders/pending")
def pending_reminders(session: Session = Depends(get_session)) -> dict:
    messages = session.scalars(
        select(OutboxMessage)
        .where(OutboxMessage.status == "pending")
        .order_by(OutboxMessage.created_at)
    ).all()
    return {"items": [reminder(m) for m in messages], "total": len(messages)}


@router.post("/reminders/run")
def run_reminders(session: Session = Depends(get_session)) -> dict:
    return reminder_service.run(session, clock.now(session))


@router.post("/reminders/{outbox_id}/ack")
def ack_reminder(
    outbox_id: str,
    session: Session = Depends(get_session),
    operator: str = Depends(current_operator),
) -> dict:
    message = session.get(OutboxMessage, outbox_id)
    if message is None:
        raise HTTPException(status_code=404, detail={"code": "not_found", "message": "提醒不存在"})
    if message.status != "handled":
        message.status = "handled"
        message.handled_at = clock.now(session)
        message.handled_by = operator
        session.commit()
        session.refresh(message)
    return {"item": reminder(message)}
