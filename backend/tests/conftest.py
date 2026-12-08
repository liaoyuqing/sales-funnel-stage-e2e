import os
import tempfile
from pathlib import Path

TMP_DIR = Path(tempfile.mkdtemp(prefix="funnel-api-test-"))
os.environ["DATABASE_URL"] = f"sqlite+pysqlite:///{(TMP_DIR / 'test.db').as_posix()}"
os.environ["ENABLE_TEST_API"] = "1"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, ENGINE  # noqa: E402
from app.main import app  # noqa: E402

OPP_ID = "6f1c2a10-0001-4a00-9000-000000002805"


@pytest.fixture()
def client():
    Base.metadata.drop_all(ENGINE)
    Base.metadata.create_all(ENGINE)
    with TestClient(app) as test_client:
        test_client.post("/api/test/reset")
        yield test_client


@pytest.fixture()
def opp_id() -> str:
    return OPP_ID
