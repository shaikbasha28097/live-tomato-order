import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
os.environ["DATABASE_URL"] = "sqlite:///./test_delivery.db"

from fastapi.testclient import TestClient
from main import app
from database import Base, engine


def test_health():
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_database_schema_is_created():
    Base.metadata.create_all(bind=engine)
    assert "users" in Base.metadata.tables
    assert "orders" in Base.metadata.tables
    assert "delivery_otp" in Base.metadata.tables
