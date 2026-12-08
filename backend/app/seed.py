"""虚构测试数据：仅 1 条商机，保证「提醒恰有 1 条」可判定。"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Opportunity

SEED_OPPORTUNITY_ID = "6f1c2a10-0001-4a00-9000-000000002805"
SEED_ORG_ID = "org-demo-0001"
SEED_SITE_ID = "site-demo-0001"
SEED_OWNER = "顾问 A"
SEED_CREATOR = "顾问 A"


def seed_if_empty(session: Session, at: datetime) -> None:
    existing = session.scalar(select(Opportunity.id).limit(1))
    if existing:
        return
    session.add(
        Opportunity(
            id=SEED_OPPORTUNITY_ID,
            org_id=SEED_ORG_ID,
            site_id=SEED_SITE_ID,
            title="示例科技 · 园区会员空间招商",
            contact_name="张三",
            owner_name=SEED_OWNER,
            stage="new",
            stage_entered_at=at,
            expected_amount_cents=12000000,
            created_by=SEED_CREATOR,
            created_at=at,
            updated_at=at,
            deleted_at=None,
        )
    )
    session.commit()


def reset(session: Session, at: datetime) -> None:
    """清空测试数据后重新播种（仅测试接口使用）。"""
    from .models import OutboxMessage, StageHistory

    session.query(StageHistory).delete()
    session.query(OutboxMessage).delete()
    session.query(Opportunity).delete()
    session.commit()
    seed_if_empty(session, at)
