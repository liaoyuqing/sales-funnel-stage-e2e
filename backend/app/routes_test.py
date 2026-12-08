"""测试专用接口：重置数据、拨动时钟、直接读 outbox。

仅在 ENABLE_TEST_API=1 时挂载，生产部署不注册这些路由。
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import clock
from .db import ENGINE, Base, SessionLocal, get_session
from .models import Opportunity, OutboxMessage, StageHistory
from .seed import SEED_OPPORTUNITY_ID, seed_if_empty
from .serializers import card, history_entry, reminder

router = APIRouter(prefix="/api/test", tags=["test"])


class ClockRequest(BaseModel):
    advance_hours: float | None = None
    advance_seconds: float | None = None
    now: str | None = None


@router.post("/reset")
def reset() -> dict:
    """清表重建 + 重新播种 + 时钟归零，让每个用例从同一前置数据开始。"""
    Base.metadata.drop_all(ENGINE)
    Base.metadata.create_all(ENGINE)
    with SessionLocal() as session:
        seeded_at = clock.now(session)
        seed_if_empty(session, seeded_at)
        # 重置即冻结业务时间：同一虚拟时刻播种，后续拨动可精确断言停留时长
        clock.pin(session, seeded_at)
        return {"ok": True, "opportunity_id": SEED_OPPORTUNITY_ID, "now": clock.isoformat(seeded_at)}


@router.post("/clock")
def set_clock(body: ClockRequest, session: Session = Depends(get_session)) -> dict:
    if body.now is not None:
        at = clock.set_now(session, clock.parse_iso(body.now))
    elif body.advance_hours is not None:
        at = clock.advance(session, body.advance_hours * 3600)
    elif body.advance_seconds is not None:
        at = clock.advance(session, body.advance_seconds)
    else:
        raise HTTPException(status_code=422, detail={"code": "bad_clock_request", "message": "缺少时间参数"})
    return {"now": clock.isoformat(at), "offset_seconds": clock.offset_seconds(session)}


@router.get("/clock")
def get_clock(session: Session = Depends(get_session)) -> dict:
    return {"now": clock.isoformat(clock.now(session)), "offset_seconds": clock.offset_seconds(session)}


@router.get("/outbox")
def outbox(session: Session = Depends(get_session)) -> dict:
    messages = session.scalars(select(OutboxMessage).order_by(OutboxMessage.created_at)).all()
    return {"items": [reminder(m) for m in messages], "total": len(messages)}


@router.get("/opportunities/{opportunity_id}/history")
def raw_history(opportunity_id: str, session: Session = Depends(get_session)) -> dict:
    entries = session.scalars(
        select(StageHistory)
        .where(StageHistory.opportunity_id == opportunity_id)
        .order_by(StageHistory.occurred_at)
    ).all()
    return {"items": [history_entry(e) for e in entries], "total": len(entries)}


@router.get("/db-info")
def db_info(session: Session = Depends(get_session)) -> dict:
    return {
        "dialect": ENGINE.dialect.name,
        "driver": ENGINE.dialect.driver,
        "database": ENGINE.url.database,
        "opportunities": session.query(Opportunity).count(),
    }
