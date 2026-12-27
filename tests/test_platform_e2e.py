import os
import sys
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
os.environ["DATABASE_URL"] = "sqlite:///./test_platform_e2e.db"
os.environ["DEMO_OTP_RESPONSE"] = "1"

import pytest
from fastapi.testclient import TestClient

from database import Base, SessionLocal, engine
from main import app
from seed import seed_database


@pytest.fixture(scope="module")
def client():
    db_file = ROOT / "test_platform_e2e.db"
    if db_file.exists():
        db_file.unlink()
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    seed_database(db)
    db.close()
    with TestClient(app) as c:
        yield c


def auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def get_otp(client: TestClient, phone: str) -> str:
    r = client.post("/api/v1/auth/otp/send", json={"phone": phone, "purpose": "register"})
    assert r.status_code == 200, r.text
    return r.json()["dev_otp"]


def test_full_delivery_ecosystem_workflow(client: TestClient):
    suffix = uuid.uuid4().hex[:6]

    # 1. Customer registers with OTP verification and logs in
    c_phone = f"9811{str(uuid.uuid4().int)[:6]}"
    c_email = f"cust_{suffix}@test.in"
    c_otp = get_otp(client, c_phone)
    r = client.post("/api/v1/auth/register/customer", json={
        "full_name": "Test Customer",
        "email": c_email,
        "phone": c_phone,
        "password": "Password123",
        "address": "Road 10, Jubilee Hills, Hyderabad",
        "latitude": 17.4319,
        "longitude": 78.4092,
        "otp_code": c_otp,
        "language": "te",
    })
    assert r.status_code == 200, r.text
    login_c = client.post("/api/v1/auth/login", json={"email": c_email, "password": "Password123"})
    assert login_c.status_code == 200, login_c.text
    c_token = login_c.json()["access_token"]

    # 2. Seller registers with OTP and adds product
    s_phone = f"9822{str(uuid.uuid4().int)[:6]}"
    s_email = f"seller_{suffix}@test.in"
    s_otp = get_otp(client, s_phone)
    r_s = client.post("/api/v1/auth/register/seller", json={
        "full_name": "Chef Vikram",
        "email": s_email,
        "phone": s_phone,
        "password": "Password123",
        "restaurant_name": f"Royal Spice {suffix}",
        "restaurant_address": "Road 36, Jubilee Hills, Hyderabad",
        "category_name": "Biryani",
        "opening_time": "10:00",
        "closing_time": "23:00",
        "business_details": "FSSAI Demo",
        "latitude": 17.4342,
        "longitude": 78.4145,
        "otp_code": s_otp,
    })
    assert r_s.status_code == 200, r_s.text
    s_token = r_s.json()["access_token"]
    s_user = r_s.json()["user"]

    prod = client.post("/api/v1/seller/products", headers=auth_headers(s_token), json={
        "name": "Special Dum Biryani",
        "category_name": "Biryani",
        "description": "Handi biryani",
        "price": 299,
        "stock": 10,
        "is_veg": False,
        "is_bestseller": True,
    })
    assert prod.status_code == 200, prod.text
    prod_id = prod.json()["id"]

    # 3. Customer searches, gets AI recommendations & uses multilingual voice assistant
    srch = client.get("/api/v1/search?q=Special+Dum")
    assert srch.status_code == 200 and srch.json()["products"]
    recs = client.get("/api/v1/ai/recommendations?lat=17.4319&lng=78.4092", headers=auth_headers(c_token))
    assert recs.status_code == 200 and len(recs.json()) >= 1
    voice_te = client.post("/api/v1/ai/voice", json={"text": "biryani", "language": "te"})
    assert voice_te.status_code == 200 and voice_te.json()["reply_text"]

    # 4. Customer places order & receives unique delivery PIN
    order_res = client.post("/api/v1/orders", headers=auth_headers(c_token), json={
        "restaurant_id": s_user["restaurant_id"],
        "items": [{"product_id": prod_id, "qty": 2}],
        "delivery_address": "Road 10, Jubilee Hills, Hyderabad",
        "delivery_lat": 17.4319,
        "delivery_lng": 78.4092,
        "payment_method": "cod",
        "cooking_note": "Extra spicy",
    })
    assert order_res.status_code == 200, order_res.text
    order = order_res.json()
    order_id = order["id"]
    delivery_pin = order["delivery_pin"]
    assert len(delivery_pin) == 6 and delivery_pin.isdigit()

    # 5. Seller receives order (NO PIN leak!) and progresses accepted -> preparing -> ready
    s_orders = client.get("/api/v1/seller/orders", headers=auth_headers(s_token)).json()
    assert s_orders and "delivery_pin" not in s_orders[0]
    assert client.post(f"/api/v1/seller/orders/{order_id}/accept", headers=auth_headers(s_token)).json()["status"] == "accepted"
    assert client.post(f"/api/v1/seller/orders/{order_id}/preparing", headers=auth_headers(s_token)).json()["status"] == "preparing"
    assert client.post(f"/api/v1/seller/orders/{order_id}/ready", headers=auth_headers(s_token)).json()["status"] == "ready"

    # 6. Rider registers with vehicle/licence details & OTP, goes online
    r_phone = f"9833{str(uuid.uuid4().int)[:6]}"
    r_email = f"rider_{suffix}@test.in"
    r_otp = get_otp(client, r_phone)
    r_reg = client.post("/api/v1/auth/register/rider", json={
        "full_name": "Arjun Rider",
        "email": r_email,
        "phone": r_phone,
        "password": "Password123",
        "personal_address": "Madhapur, Hyderabad",
        "vehicle_type": "bike",
        "vehicle_reg_number": "TS09XY1234",
        "driving_licence": "DL-TS09-99999",
        "latitude": 17.4335,
        "longitude": 78.4130,
        "otp_code": r_otp,
    })
    assert r_reg.status_code == 200, r_reg.text
    r_token = r_reg.json()["access_token"]
    r_user = r_reg.json()["user"]
    assert client.post("/api/v1/rider/availability", headers=auth_headers(r_token), json={"is_online": True, "lat": 17.4335, "lng": 78.4130}).status_code == 200

    # 7. Rider receives delivery request (NO PIN leak!) and accepts + picks up
    reqs = client.get("/api/v1/rider/requests", headers=auth_headers(r_token)).json()
    matched = [x for x in reqs if x["id"] == order_id]
    assert matched and "delivery_pin" not in matched[0]
    acc = client.post(f"/api/v1/rider/orders/{order_id}/accept", headers=auth_headers(r_token))
    assert acc.status_code == 200 and "delivery_pin" not in acc.json()
    pu = client.post(f"/api/v1/rider/orders/{order_id}/pickup", headers=auth_headers(r_token))
    assert pu.status_code == 200 and pu.json()["status"] == "picked_up"

    # 8. Rider updates GPS live & customer changes delivery location
    loc = client.post("/api/v1/rider/location", headers=auth_headers(r_token), json={"lat": 17.4325, "lng": 78.4110})
    assert loc.status_code == 200 and loc.json()["recorded"] is True

    cust_moved = client.patch(f"/api/v1/orders/{order_id}/location", headers=auth_headers(c_token), json={
        "lat": 17.4483,
        "lng": 78.3804,
        "address": "HITEC City Cyber Gateway",
    })
    assert cust_moved.status_code == 200
    assert cust_moved.json()["delivery_address"] == "HITEC City Cyber Gateway"

    # Rider sees updated customer location immediately
    rider_view = client.get(f"/api/v1/orders/{order_id}", headers=auth_headers(r_token)).json()
    assert rider_view["delivery"]["lat"] == 17.4483
    assert "delivery_pin" not in rider_view

    # 9. Delivery PIN verification: wrong PIN MUST fail, correct PIN MUST complete delivery
    wrong_pin = "000000" if delivery_pin != "000000" else "999999"
    bad = client.post(f"/api/v1/rider/orders/{order_id}/verify-pin", headers=auth_headers(r_token), json={"pin": wrong_pin})
    assert bad.status_code == 400
    still_active = client.get(f"/api/v1/orders/{order_id}", headers=auth_headers(c_token)).json()
    assert still_active["status"] == "picked_up"

    good = client.post(f"/api/v1/rider/orders/{order_id}/verify-pin", headers=auth_headers(r_token), json={"pin": delivery_pin})
    assert good.status_code == 200 and good.json()["verified"] is True
    assert good.json()["order"]["status"] == "delivered"
    assert good.json()["order"]["payment_status"] == "paid"

    # 10. Admin monitors entire ecosystem, verifies rider & seller, manages complaints & activity
    adm = client.post("/api/v1/auth/login", json={"email": "admin@swiftcart.in", "password": "Admin@1234"})
    assert adm.status_code == 200, adm.text
    a_token = adm.json()["access_token"]

    ov = client.get("/api/v1/admin/overview", headers=auth_headers(a_token)).json()
    assert ov["delivered_orders"] >= 1 and ov["gross_revenue"] > 0
    assert client.post(f"/api/v1/admin/riders/{r_user['rider_id']}/verify", headers=auth_headers(a_token), json={"is_verified": True}).json()["is_verified"] is True
    assert client.post(f"/api/v1/admin/sellers/{s_user['seller_id']}/verify", headers=auth_headers(a_token), json={"is_verified": True}).json()["is_verified"] is True
    logs = client.get("/api/v1/admin/activity", headers=auth_headers(a_token)).json()
    assert any(l["action"] == "delivery_verified" for l in logs)

    # Complaint submission & resolution
    comp = client.post("/api/v1/complaints", headers=auth_headers(c_token), json={"order_id": order_id, "subject": "Packaging check", "message": "Small lid looseness."})
    assert comp.status_code == 200
    res_c = client.post(f"/api/v1/admin/complaints/{comp.json()['id']}/resolve", headers=auth_headers(a_token), json={"resolution": "Credited ₹50 goodwill coupon."})
    assert res_c.status_code == 200 and res_c.json()["status"] == "resolved"
