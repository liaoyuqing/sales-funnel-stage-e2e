"""阶段引擎：看板、瀑布流、提醒任务共用同一套阶段定义与迁移规则。

阶段顺序固定：新线索 -> 已联系 -> 预约参观 -> 方案报价 -> 合同（终态）。
禁止跳级；回退必须填写原因。
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class StageDef:
    key: str
    label: str
    sla_days: int | None


STAGES: tuple[StageDef, ...] = (
    StageDef("new", "新线索", None),
    StageDef("contacted", "已联系", 3),
    StageDef("visit", "预约参观", 7),
    StageDef("proposal", "方案报价", 7),
    StageDef("contract", "合同", 14),
)
STAGE_BY_KEY = {stage.key: stage for stage in STAGES}
STAGE_ORDER = [stage.key for stage in STAGES]
TERMINAL_STAGES = frozenset({"contract"})


class TransitionError(Exception):
    """阶段迁移被拒绝；status_code 统一映射到 HTTP 409/422。"""

    def __init__(self, status_code: int, code: str, message: str, **extra) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra

    def detail(self) -> dict:
        return {"code": self.code, "message": self.message, **self.extra}


def stage_index(key: str) -> int:
    return STAGE_ORDER.index(key)


def stage_def(key: str) -> StageDef:
    return STAGE_BY_KEY[key]


def stage_label(key: str) -> str:
    return STAGE_BY_KEY[key].label if key in STAGE_BY_KEY else key


def sla_days(key: str) -> int | None:
    return STAGE_BY_KEY[key].sla_days if key in STAGE_BY_KEY else None


def deadline_of(stage: str, entered_at: datetime) -> datetime | None:
    days = sla_days(stage)
    return None if days is None else entered_at + timedelta(days=days)


def is_overdue(stage: str, entered_at: datetime, at: datetime) -> bool:
    deadline = deadline_of(stage, entered_at)
    return deadline is not None and at > deadline


def validate_transition(from_stage: str, to_stage: str, reason: str | None) -> None:
    """只做规则判断，不碰数据库；失败抛 TransitionError。"""
    if to_stage not in STAGE_BY_KEY:
        raise TransitionError(422, "unknown_stage", f"未知阶段：{to_stage}")
    if from_stage == to_stage:
        raise TransitionError(409, "stage_unchanged", "目标阶段与当前阶段相同")
    if from_stage in TERMINAL_STAGES:
        raise TransitionError(409, "terminal_stage", "合同为终态，不能再变更阶段")

    delta = stage_index(to_stage) - stage_index(from_stage)
    if delta > 1:
        required = STAGE_BY_KEY[STAGE_ORDER[stage_index(from_stage) + 1]]
        raise TransitionError(
            409,
            "stage_skip_forbidden",
            f"不能跳级推进：需先完成「{required.label}」阶段",
            required_stage=required.key,
            required_stage_label=required.label,
        )
    if delta < 0 and not (reason or "").strip():
        raise TransitionError(
            422,
            "rollback_reason_required",
            "回退阶段必须填写原因",
            target_stage=to_stage,
        )
