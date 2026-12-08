"""FastAPI 入口：挂载业务接口、测试接口与前端静态产物。"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from . import clock
from .db import ENGINE, Base, SessionLocal
from .routes_sales import router as sales_router
from .routes_test import router as test_router
from .seed import seed_if_empty

BASE_DIR = Path(__file__).resolve().parent.parent
WEB_DIST = Path(os.getenv("WEB_DIST", str(BASE_DIR.parent / "web" / "dist")))
ENABLE_TEST_API = os.getenv("ENABLE_TEST_API", "0") == "1"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # 测试/演示环境可用 RESET_DB_ON_START=1 重建表，避免旧库结构残留
    if os.getenv("RESET_DB_ON_START") == "1":
        Base.metadata.drop_all(ENGINE)
    Base.metadata.create_all(ENGINE)
    with SessionLocal() as session:
        seed_if_empty(session, clock.now(session))
    yield


app = FastAPI(title="会员空间平台 · 招商漏斗（E2E 被测应用）", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(sales_router)
if ENABLE_TEST_API:
    app.include_router(test_router)


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "dialect": ENGINE.dialect.name,
        "test_api": ENABLE_TEST_API,
        "web_dist": WEB_DIST.is_dir(),
    }


@app.get("/{full_path:path}", include_in_schema=False)
def spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail={"code": "not_found", "message": "接口不存在"})
    if WEB_DIST.is_dir():
        candidate = (WEB_DIST / full_path).resolve()
        if candidate.is_file() and str(candidate).startswith(str(WEB_DIST.resolve())):
            return FileResponse(candidate)
        index = WEB_DIST / "index.html"
        if index.is_file():
            return FileResponse(index)
    raise HTTPException(status_code=404, detail={"code": "web_dist_missing", "message": "前端产物缺失，请先执行 npm run build"})
