"""可控时钟：默认走真实 UTC；测试拨动后冻结在虚拟时间，只有再次拨动才前进。"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from .models import ClockState

CLOCK_ID = 1
ISO_FORMAT = "%Y-%m-%dT%H:%M:%SZ"


def real_now() -> datetime:
    """统一使用「naive UTC」，SQLite / PostgreSQL 行为一致。"""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def isoformat(value: datetime | None) -> str | None:
    if value is None:
        return None
    return value.replace(microsecond=0).strftime(ISO_FORMAT)


def parse_iso(value: str) -> datetime:
    text = value.strip().replace("Z", "+00:00")
    parsed = datetime.fromisoformat(text)
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    return parsed


def _state(session: Session) -> ClockState | None:
    return session.get(ClockState, CLOCK_ID)


def now(session: Session) -> datetime:
    state = _state(session)
    if state is not None and state.pinned_now is not None:
        return state.pinned_now
    offset = float(state.offset_seconds) if state is not None else 0.0
    return real_now() + timedelta(seconds=offset)


def pin(session: Session, at: datetime) -> datetime:
    """把业务时间冻结在 at；之后只有显式拨动才会前进。"""
    state = _state(session)
    if state is None:
        state = ClockState(id=CLOCK_ID, offset_seconds=0.0, pinned_now=at, updated_at=real_now())
        session.add(state)
    else:
        state.pinned_now = at
        state.updated_at = real_now()
    session.commit()
    return at


def advance(session: Session, seconds: float) -> datetime:
    return pin(session, now(session) + timedelta(seconds=seconds))


def set_now(session: Session, target: datetime) -> datetime:
    return pin(session, target)


def offset_seconds(session: Session) -> float:
    """业务时间相对真实时间的偏移，用于展示/取证。"""
    return (now(session) - real_now()).total_seconds()
