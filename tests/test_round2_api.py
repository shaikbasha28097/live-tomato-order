import hashlib
import hmac
import json
import time
import uuid
import urllib.request
import urllib.error


BASE = "http://127.0.0.1:8000"


def request(path, method="GET", body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(
        BASE + path, data=data, headers=headers, method=method
    )
    with urllib.request.urlopen(req) as response:
        return json.load(response)


def test_round_two_workflow():
    actors = request("/api/eval/actors", "POST", {
        "riders": 1,
        "restaurants": 1,
        "customers": 1,
        "near": {"lat": 17.385, "lng": 78.4867},
        "rider_capacity": 2,
    })
    customer = actors["customers"][0]
    restaurant = actors["restaurants"][0]
    rider = actors["riders"][0]

    order = request("/api/orders", "POST", {
        "restaurant_id": restaurant["id"],
        "pickup": {"lat": 17.385, "lng": 78.4867},
        "delivery": {"lat": 17.395, "lng": 78.4967},
        "total": 499,
    }, customer["token"])
    assert order["status"] == "PLACED"
    assert set(order).issuperset({"id", "status", "total"})

    raw = json.dumps({
        "id": "evt-" + str(uuid.uuid4()),
        "type": "payment.succeeded",
        "data": {"order_id": order["id"], "amount": 499},
    }, separators=(",", ":")).encode()
    timestamp = str(int(time.time()))
    signature = hmac.new(
        b"whsec_aiopen_r2_test",
        (timestamp + ".").encode() + raw,
        hashlib.sha256,
    ).hexdigest()
    payment_request = urllib.request.Request(
        BASE + "/api/payments/webhook",
        data=raw,
        headers={
            "Content-Type": "application/json",
            "X-Signature": f"t={timestamp},v1={signature}",
        },
        method="POST",
    )
    with urllib.request.urlopen(payment_request) as response:
        payment = json.load(response)
    assert payment["payment_status"] == "SUCCEEDED"

    accepted = request(
        f"/api/orders/{order['id']}/status",
        "POST",
        {"status": "ACCEPTED"},
        restaurant["token"],
    )
    assert accepted["status"] == "ACCEPTED"
    ready = request(
        f"/api/orders/{order['id']}/status",
        "POST",
        {"status": "READY"},
        restaurant["token"],
    )
    assert ready["status"] == "READY"

    time.sleep(2)
    offers = request(
        f"/api/riders/{rider['id']}/offers",
        token=rider["token"],
    )
    assert offers["offers"]

    offer = offers["offers"][0]
    assignment = request(
        f"/api/riders/{rider['id']}/offers/{offer['offer_id']}/accept",
        "POST",
        {},
        rider["token"],
    )
    assert assignment["status"] == "ACCEPTED"

    tracked = request(
        f"/api/orders/{order['id']}",
        token=customer["token"],
    )
    assert tracked["rider_id"] == rider["id"]


def test_idempotency_and_payment_replay():
    actors = request("/api/eval/actors", "POST", {
        "riders": 1,
        "restaurants": 1,
        "customers": 1,
        "near": {"lat": 17.385, "lng": 78.4867},
        "rider_capacity": 2,
    })
    customer = actors["customers"][0]
    restaurant = actors["restaurants"][0]
    payload = {
        "restaurant_id": restaurant["id"],
        "pickup": {"lat": 17.385, "lng": 78.4867},
        "delivery": {"lat": 17.395, "lng": 78.4967},
        "total": 321,
    }

    first = urllib.request.Request(
        BASE + "/api/orders",
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + customer["token"],
            "Idempotency-Key": "same-round2-key",
        },
        method="POST",
    )
    with urllib.request.urlopen(first) as response:
        first_order = json.load(response)
    second = urllib.request.Request(
        BASE + "/api/orders",
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + customer["token"],
            "Idempotency-Key": "same-round2-key",
        },
        method="POST",
    )
    with urllib.request.urlopen(second) as response:
        second_order = json.load(response)
    assert first_order["id"] == second_order["id"]

    raw = json.dumps({
        "id": "evt-replay-" + str(uuid.uuid4()),
        "type": "payment.succeeded",
        "data": {"order_id": first_order["id"], "amount": 321},
    }, separators=(",", ":")).encode()
    timestamp = str(int(time.time()))
    signature = hmac.new(
        b"whsec_aiopen_r2_test",
        (timestamp + ".").encode() + raw,
        hashlib.sha256,
    ).hexdigest()

    def webhook_request():
        return urllib.request.Request(
            BASE + "/api/payments/webhook",
            data=raw,
            headers={
                "Content-Type": "application/json",
                "X-Signature": f"t={timestamp},v1={signature}",
            },
            method="POST",
        )

    with urllib.request.urlopen(webhook_request()) as response:
        assert json.load(response)["payment_status"] == "SUCCEEDED"
    try:
        urllib.request.urlopen(webhook_request())
        raise AssertionError("Replay webhook was accepted")
    except urllib.error.HTTPError as error:
        assert error.code == 409
