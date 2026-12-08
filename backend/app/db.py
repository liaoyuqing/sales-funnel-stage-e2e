"""数据库连接与会话（SQLAlchemy 2.x）。

默认 SQLite：一条命令即可复跑；设置 DATABASE_URL 可切到真实 PostgreSQL 16。
"""
from __future__ import annotations

import os
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_SQLITE_PATH = BASE_DIR / "var" / "funnel.db"
DEFAULT_SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)


def database_url() -> str:
    """优先读环境变量，缺省落到 backend/var/funnel.db。"""
    return os.getenv("DATABASE_URL") or f"sqlite+pysqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"


class Base(DeclarativeBase):
    pass


def make_engine(url: str) -> Engine:
    if url.startswith("sqlite"):
        return create_engine(url, future=True, connect_args={"check_same_thread": False})
    return create_engine(url, future=True, pool_pre_ping=True)


ENGINE = make_engine(database_url())
SessionLocal = sessionmaker(bind=ENGINE, autoflush=False, expire_on_commit=False, future=True)


def get_session():
    """FastAPI 依赖：每请求一个会话。"""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
