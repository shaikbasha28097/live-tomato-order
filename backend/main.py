import asyncio
import hashlib
import hmac
import json
import math
import os
import time
from datetime import datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pathlib import Path
from jose import JWTError, jwt
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from database import SessionLocal, engine, get_db
from models import Base as LegacyBase
from competition_models import Actor, CompetitionOrder, DispatchOffer, IdempotencyRecord, PaymentEvent, new_id
from competition_models import Base as CompetitionBase
from platform_api import UPLOAD_DIR, router as platform_router
from seed import seed_database


JWT_SECRET = os.getenv("JWT_SECRET", "local-development-secret-change-me")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "600"))
EVAL_ACTORS_ENABLED = os.getenv("EVAL_ACTORS_ENABLED", "1").lower() in {"1", "true", "yes"}
WEBHOOK_SECRET = os.getenv("WEBHOOK_SECRET", "whsec_aiopen_r2_test")

app = FastAPI(title="Tomato Dispatch Backend", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[v.strip() for v in os.getenv("ALLOWED_ORIGINS", "*").split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(platform_router)
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
_IMAGES_DIR = Path(__file__).resolve().parent.parent / "CUSTOMER" / "FrontEnd" / "public" / "images"
if _IMAGES_DIR.exists():
    app.mount("/images", StaticFiles(directory=str(_IMAGES_DIR)), name="images")


def error_response(status: int, code: str, message: str, details: Any = None):
    return JSONResponse(status_code=status, content={
        "error": {"code": code, "message": message, "details": details}
    })


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    code = exc.detail if isinstance(exc.detail, str) else "REQUEST_ERROR"
    return error_response(exc.status_code, code.upper().replace(" ", "_"), exc.detail if isinstance(exc.detail, str) else "Request failed")


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return error_response(422, "VALIDATION_ERROR", "Invalid request", exc.errors())


@app.exception_handler(Exception)
async def unexpected_exception_handler(request: Request, exc: Exception):
    return error_response(500, "INTERNAL_ERROR", "An unexpected error occurred")


def create_token(actor: Actor) -> str:
    payload = {
        "sub": actor.id,
        "role": actor.role,
        "exp": datetime.utcnow() + timedelta(minutes=JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def get_actor(authorization: str = Header(...), db: Session = Depends(get_db)) -> Actor:
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Bearer token required")
    token = authorization[7:].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        actor_id = payload.get("sub")
    except JWTError as exc:
        raise HTTPException(401, "Invalid or expired token") from exc
    actor = db.get(Actor, actor_id)
    if not actor:
        raise HTTPException(401, "Actor not found")
    return actor


def require_roles(*roles: str):
    def guard(actor: Actor = Depends(get_actor)):
        if actor.role not in roles:
            raise HTTPException(403, "Insufficient permissions")
        return actor
    return guard


def serialize_order(order: CompetitionOrder) -> dict:
    return {
        "id": order.id,
        "status": order.status,
        "total": order.total,
        "customer_id": order.customer_id,
        "restaurant_id": order.restaurant_id,
        "payment_status": order.payment_status,
        "pickup": {"lat": order.pickup_lat, "lng": order.pickup_lng},
        "delivery": {"lat": order.delivery_lat, "lng": order.delivery_lng},
        "rider_id": order.assigned_rider_id,
        "created_at": order.created_at.isoformat(),
        "updated_at": order.updated_at.isoformat(),
    }


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0, 1 - a)))


class EvalActorsRequest(BaseModel):
    riders: int = Field(ge=0)
    restaurants: int = Field(ge=0)
    customers: int = Field(ge=0)
    near: dict[str, float]
    rider_capacity: int = Field(default=2, ge=1)


class StatusRequest(BaseModel):
    status: str


class LocationRequest(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    # Accept longitude aliases for flexible integration


class SupportRequest(BaseModel):
    question: str = Field(min_length=1)
    order_id: str | None = None


dispatch_queue: asyncio.Queue[str] = asyncio.Queue()
dispatch_locks: dict[str, asyncio.Lock] = {}
track_subscribers: dict[str, set[asyncio.Queue]] = {}
worker_started = False


def broadcast(order_id: str, event: dict):
    for queue in list(track_subscribers.get(order_id, set())):
        try:
            queue.put_nowait(event)
        except asyncio.QueueFull:
            pass


@app.on_event("startup")
def startup():
    LegacyBase.metadata.create_all(bind=engine)
    CompetitionBase.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    except Exception as exc:
        print(f"Seed skipped or failed: {exc}")
    finally:
        db.close()


@app.get("/health")
def health():
    return {"status": "ok", "service": "tomato-dispatch"}


@app.post("/api/eval/actors")
def create_eval_actors(payload: EvalActorsRequest, db: Session = Depends(get_db)):
    if not EVAL_ACTORS_ENABLED:
        raise HTTPException(404, "Evaluation actor creation is disabled")
    db.query(Actor).filter(Actor.role == "rider").update(
        {"online": False},
        synchronize_session=False,
    )
    db.commit()
    response = {"riders": [], "restaurants": [], "customers": []}
    for role, count in (
        ("riders", payload.riders),
        ("restaurants", payload.restaurants),
        ("customers", payload.customers),
    ):
        singular = role[:-1]
        for index in range(count):
            actor = Actor(
                id=new_id(),
                role="rider" if singular == "rider" else singular,
                token_hash=hashlib.sha256(str(uuid4()).encode()).hexdigest(),
                capacity=payload.rider_capacity if singular == "rider" else 0,
                latitude=float(payload.near["lat"]) + (index * 0.0001),
                longitude=float(payload.near["lng"]) + (index * 0.0001),
                online=True,
                last_ping=datetime.utcnow() if singular == "rider" else None,
            )
            db.add(actor)
            token = create_token(actor)
            actor.token_hash = hashlib.sha256(token.encode()).hexdigest()
            response[role].append({
                "id": actor.id,
                "token": token,
                **({"capacity": actor.capacity} if singular == "rider" else {}),
            })
    db.commit()
    return response


class RegisterRequest(BaseModel):
    email: str
    phone: str = "0000000000"
    password: str = "password123"
    full_name: str = "User"
    role: str


@app.post("/api/auth/register")
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    if payload.role not in {"customer", "restaurant", "rider", "admin"}:
        raise HTTPException(422, "Invalid role")
    actor = Actor(role=payload.role, capacity=2 if payload.role == "rider" else 0,
                  id=new_id(),
                  token_hash=hashlib.sha256(str(uuid4()).encode()).hexdigest(),
                  latitude=None, longitude=None, online=payload.role == "rider")
    db.add(actor)
    db.flush()
    token = create_token(actor)
    actor.token_hash = hashlib.sha256(token.encode()).hexdigest()
    db.commit()
    return {"access_token": token, "token_type": "bearer", "role": payload.role}


@app.get("/api/me")
def me(actor: Actor = Depends(get_actor)):
    return {"id": actor.id, "role": actor.role}


@app.post("/api/orders")
async def create_order(
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    actor: Actor = Depends(require_roles("customer", "admin")),
    db: Session = Depends(get_db),
):
    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(422, "Invalid JSON body") from exc
    if not isinstance(body, dict):
        raise HTTPException(422, "Request body must be a JSON object")
    if idempotency_key:
        existing = db.query(IdempotencyRecord).filter(
            IdempotencyRecord.key == idempotency_key,
            IdempotencyRecord.actor_id == actor.id,
        ).first()
        if existing:
            return json.loads(existing.response_json)
    customer_id = str(body.get("customer_id") or actor.id)
    if actor.role == "customer" and customer_id != actor.id:
        raise HTTPException(403, "Customers cannot create orders for another customer")
    restaurant_id = str(body.get("restaurant_id") or body.get("shop_id") or "")
    if not restaurant_id:
        raise HTTPException(422, "restaurant_id is required")
    pickup = body.get("pickup") or {}
    delivery = body.get("delivery") or body.get("address") or {}
    near_pickup = pickup.get("lat", pickup.get("latitude", body.get("pickup_lat")))
    near_lng = pickup.get("lng", pickup.get("longitude", body.get("pickup_lng")))
    drop_lat = delivery.get("lat", delivery.get("latitude", body.get("delivery_lat")))
    drop_lng = delivery.get("lng", delivery.get("longitude", body.get("delivery_lng")))
    if any(value is None for value in (near_pickup, near_lng, drop_lat, drop_lng)):
        near_actor = db.get(Actor, restaurant_id)
        fallback = (near_actor.latitude, near_actor.longitude) if near_actor and near_actor.latitude is not None else (17.385, 78.4867)
        near_pickup = near_pickup if near_pickup is not None else fallback[0]
        near_lng = near_lng if near_lng is not None else fallback[1]
        drop_lat = drop_lat if drop_lat is not None else fallback[0] + 0.01
        drop_lng = drop_lng if drop_lng is not None else fallback[1] + 0.01
    total = body.get("total", body.get("amount", 0))
    try:
        total = float(total)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "total must be a number") from exc
    order = CompetitionOrder(
        customer_id=customer_id,
        restaurant_id=restaurant_id,
        status="PLACED",
        total=total,
        payment_status="PENDING",
        pickup_lat=float(near_pickup),
        pickup_lng=float(near_lng),
        delivery_lat=float(drop_lat),
        delivery_lng=float(drop_lng),
        idempotency_key=idempotency_key,
        payload_json=json.dumps(body),
    )
    db.add(order)
    db.flush()
    response = serialize_order(order)
    if idempotency_key:
        db.add(IdempotencyRecord(
            key=idempotency_key,
            actor_id=actor.id,
            order_id=order.id,
            response_json=json.dumps(response),
        ))
    db.commit()
    broadcast(order.id, {"type": "status", "order_id": order.id, "status": order.status})
    return response


@app.get("/api/orders/{order_id}")
def get_order(order_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    order = db.get(CompetitionOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    if actor.role == "customer" and actor.id != order.customer_id:
        raise HTTPException(403, "Not your order")
    if actor.role == "restaurant" and actor.id != order.restaurant_id:
        raise HTTPException(403, "Not your restaurant order")
    if actor.role == "rider" and actor.id != order.assigned_rider_id:
        raise HTTPException(403, "Order is not assigned to you")
    return serialize_order(order)


@app.post("/api/orders/{order_id}/status")
async def update_order_status(order_id: str, payload: StatusRequest,
                              actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    order = db.get(CompetitionOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    target = payload.status.upper()
    allowed = {
        ("PLACED", "ACCEPTED"): "restaurant",
        ("ACCEPTED", "READY"): "restaurant",
        ("READY", "PICKED_UP"): "rider",
        ("PICKED_UP", "DELIVERED"): "rider",
        ("PLACED", "CANCELLED"): "customer",
        ("ACCEPTED", "CANCELLED"): "customer",
        ("READY", "CANCELLED"): "customer",
    }
    transition_role = allowed.get((order.status, target))
    if not transition_role:
        raise HTTPException(409, f"Illegal transition from {order.status} to {target}")
    if actor.role != transition_role and actor.role != "admin":
        raise HTTPException(403, f"Only {transition_role} can perform this transition")
    if target == "ACCEPTED" and order.payment_status != "SUCCEEDED":
        raise HTTPException(409, "Payment must succeed before the order is accepted")
    if target in {"PICKED_UP", "DELIVERED"} and actor.role != "admin" and order.assigned_rider_id != actor.id:
        raise HTTPException(403, "Order is not assigned to you")
    if target == "CANCELLED" and actor.role == "customer" and actor.id != order.customer_id:
        raise HTTPException(403, "Not your order")
    order.status = target
    order.updated_at = datetime.utcnow()
    db.commit()
    broadcast(order_id, {"type": "status", "order_id": order_id, "status": target})
    if target == "READY":
        await dispatch_queue.put(order_id)
    return serialize_order(order)


@app.post("/api/riders/{rider_id}/location")
async def update_rider_location(rider_id: str, request: Request,
                                actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role != "rider" or actor.id != rider_id:
        raise HTTPException(403, "Rider can only update their own location")
    body = await request.json()
    lat = body.get("lat", body.get("latitude"))
    lng = body.get("lng", body.get("longitude", body.get("lon")))
    if lat is None or lng is None:
        raise HTTPException(422, "lat and lng are required")
    lat = float(lat)
    lng = float(lng)
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise HTTPException(422, "Location outside valid coordinate range")
    actor.latitude = lat
    actor.longitude = lng
    actor.online = True
    actor.last_ping = datetime.utcnow()
    db.commit()
    assignments = db.query(CompetitionOrder).filter(
        CompetitionOrder.assigned_rider_id == rider_id,
        CompetitionOrder.status.in_(["ACCEPTED", "READY", "PICKED_UP"]),
    ).all()
    for order in assignments:
        broadcast(order.id, {"type": "location", "order_id": order.id, "rider_id": rider_id,
                             "lat": lat, "lng": lng})
    return {"id": rider_id, "lat": lat, "lng": lng, "recorded_at": actor.last_ping.isoformat()}


@app.get("/api/riders/{rider_id}/offers")
def get_rider_offers(rider_id: str, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role != "rider" or actor.id != rider_id:
        raise HTTPException(403, "Rider can only view their own offers")
    offers = db.query(DispatchOffer).filter(
        DispatchOffer.rider_id == rider_id,
        DispatchOffer.status == "PENDING",
        DispatchOffer.expires_at > datetime.utcnow(),
    ).order_by(DispatchOffer.created_at.asc()).all()
    return {"offers": [{"offer_id": offer.id, "order_id": offer.order_id} for offer in offers]}


def rider_is_available(db: Session, rider: Actor) -> bool:
    if not rider.online or not rider.last_ping:
        return False
    if (datetime.utcnow() - rider.last_ping).total_seconds() > 60:
        return False
    active = db.query(CompetitionOrder).filter(
        CompetitionOrder.assigned_rider_id == rider.id,
        CompetitionOrder.status.in_(["ACCEPTED", "READY", "PICKED_UP"]),
    ).count()
    return active < rider.capacity


def get_nearest_riders(db: Session, order: CompetitionOrder, excluded: set[str]) -> list[Actor]:
    riders = db.query(Actor).filter(Actor.role == "rider").all()
    ranked = []
    for rider in riders:
        if rider.id in excluded or not rider_is_available(db, rider) or rider.latitude is None:
            continue
        distance = haversine_km(rider.latitude, rider.longitude, order.pickup_lat, order.pickup_lng)
        if distance <= float(os.getenv("DISPATCH_RADIUS_KM", "25")):
            ranked.append((distance, rider))
    ranked.sort(key=lambda item: item[0])
    return [rider for _, rider in ranked]


@app.post("/api/riders/{rider_id}/offers/{offer_id}/accept")
async def accept_offer(rider_id: str, offer_id: str, actor: Actor = Depends(get_actor),
                       db: Session = Depends(get_db)):
    if actor.role != "rider" or actor.id != rider_id:
        raise HTTPException(403, "Rider can only accept their own offers")
    offer = db.get(DispatchOffer, offer_id)
    if not offer:
        raise HTTPException(404, "Offer not found")
    if offer.rider_id != rider_id:
        raise HTTPException(403, "Offer belongs to another rider")
    if offer.expires_at < datetime.utcnow():
        offer.status = "EXPIRED"
        db.commit()
        raise HTTPException(410, "Offer has expired")
    if offer.status != "PENDING":
        raise HTTPException(409, f"Offer is already {offer.status}")
    lock = dispatch_locks.setdefault(offer.order_id, asyncio.Lock())
    async with lock:
        db.expire_all()
        order = db.get(CompetitionOrder, offer.order_id)
        if not order:
            raise HTTPException(404, "Order not found")
        if order.status != "READY":
            raise HTTPException(409, "Order is no longer ready for dispatch")
        if order.assigned_rider_id:
            raise HTTPException(409, "Order is already assigned")
        if not rider_is_available(db, actor):
            raise HTTPException(409, "Rider is unavailable or at capacity")
        offer.status = "ACCEPTED"
        order.assigned_rider_id = rider_id
        db.query(DispatchOffer).filter(
            DispatchOffer.order_id == order.id,
            DispatchOffer.id != offer.id,
            DispatchOffer.status == "PENDING",
        ).update({"status": "SUPERSEDED"}, synchronize_session=False)
        db.commit()
        broadcast(order.id, {"type": "assignment", "order_id": order.id,
                             "rider_id": rider_id, "status": order.status})
        return {"offer_id": offer.id, "order_id": order.id, "status": "ACCEPTED", "rider_id": rider_id}


@app.get("/api/orders/{order_id}/track")
async def track_order(order_id: str, request: Request, actor: Actor = Depends(get_actor),
                      db: Session = Depends(get_db)):
    order = db.get(CompetitionOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    if actor.role == "customer" and actor.id != order.customer_id:
        raise HTTPException(403, "Not your order")
    queue: asyncio.Queue = asyncio.Queue(maxsize=100)
    track_subscribers.setdefault(order_id, set()).add(queue)

    async def event_stream():
        try:
            location = None
            if order.assigned_rider_id:
                rider = db.get(Actor, order.assigned_rider_id)
                if rider and rider.latitude is not None:
                    location = {"lat": rider.latitude, "lng": rider.longitude}
            distance = haversine_km(
                location["lat"] if location else order.pickup_lat,
                location["lng"] if location else order.pickup_lng,
                order.delivery_lat,
                order.delivery_lng,
            )
            eta_seconds = max(60, int(distance / 30 * 3600))
            initial = {"type": "snapshot", "order_id": order_id, "status": order.status,
                       "rider_location": location, "eta_seconds": eta_seconds}
            yield f"data: {json.dumps(initial)}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=15)
                    if event.get("type") == "location":
                        lat, lng = event["lat"], event["lng"]
                        distance = haversine_km(lat, lng, order.delivery_lat, order.delivery_lng)
                        event["eta_seconds"] = max(60, int(distance / 30 * 3600))
                    yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            track_subscribers[order_id].discard(queue)

    return StreamingResponse(event_stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def verify_webhook_signature(raw_body: bytes, signature_header: str | None) -> bool:
    if not signature_header:
        return False
    parts = dict(part.strip().split("=", 1) for part in signature_header.split(",") if "=" in part)
    timestamp = parts.get("t")
    signature = parts.get("v1", "")
    if not timestamp or not signature:
        return False
    try:
        signed_at = int(timestamp)
    except ValueError:
        return False
    if abs(int(time.time()) - signed_at) > 300:
        return False
    expected = hmac.new(WEBHOOK_SECRET.encode(), f"{timestamp}.{raw_body.decode()}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


@app.post("/api/payments/webhook")
async def payment_webhook(request: Request, x_signature: str | None = Header(default=None, alias="X-Signature"),
                          db: Session = Depends(get_db)):
    raw = await request.body()
    if not verify_webhook_signature(raw, x_signature):
        raise HTTPException(401, "Invalid payment webhook signature")
    try:
        body = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(422, "Invalid JSON body") from exc
    event_id = str(body.get("id", ""))
    event_type = str(body.get("type", ""))
    data = body.get("data") or {}
    order_id = str(data.get("order_id", ""))
    if not event_id or not order_id:
        raise HTTPException(422, "id and data.order_id are required")
    existing = db.get(PaymentEvent, event_id)
    if existing:
        raise HTTPException(409, "Payment event already processed")
    order = db.get(CompetitionOrder, order_id)
    if not order:
        raise HTTPException(404, "Order not found")
    amount = float(data.get("amount", 0))
    db.add(PaymentEvent(
        id=event_id,
        event_type=event_type,
        order_id=order_id,
        amount=amount,
        raw_body_hash=hashlib.sha256(raw).hexdigest(),
    ))
    if event_type == "payment.succeeded":
        order.payment_status = "SUCCEEDED"
    else:
        order.payment_status = "FAILED"
    db.commit()
    broadcast(order_id, {"type": "payment", "order_id": order_id,
                         "payment_status": order.payment_status})
    return {"received": True, "order_id": order_id, "payment_status": order.payment_status}


async def dispatch_next(order_id: str):
    db = next(get_db())
    try:
        lock = dispatch_locks.setdefault(order_id, asyncio.Lock())
        async with lock:
            order = db.get(CompetitionOrder, order_id)
            if not order or order.status != "READY" or order.assigned_rider_id:
                return
            db.query(DispatchOffer).filter(
                DispatchOffer.order_id == order_id,
                DispatchOffer.status == "PENDING",
                DispatchOffer.expires_at < datetime.utcnow(),
            ).update({"status": "EXPIRED"}, synchronize_session=False)
            db.commit()
            previously_offered = {
                offer.rider_id for offer in db.query(DispatchOffer).filter(
                    DispatchOffer.order_id == order_id
                ).all()
            }
            active_pending = db.query(DispatchOffer).filter(
                DispatchOffer.order_id == order_id,
                DispatchOffer.status == "PENDING",
                DispatchOffer.expires_at > datetime.utcnow(),
            ).first()
            if active_pending:
                return
            riders = get_nearest_riders(db, order, previously_offered)
            if not riders:
                return
            rider = riders[0]
            offer = DispatchOffer(
                order_id=order_id,
                rider_id=rider.id,
                status="PENDING",
                expires_at=datetime.utcnow() + timedelta(seconds=30),
            )
            db.add(offer)
            db.commit()
            broadcast(order_id, {"type": "offer", "order_id": order_id,
                                 "offer_id": offer.id, "rider_id": rider.id})
    finally:
        db.close()


async def dispatch_worker():
    while True:
        try:
            order_id = await asyncio.wait_for(dispatch_queue.get(), timeout=1)
            await dispatch_next(order_id)
        except asyncio.TimeoutError:
            pass
        db = next(get_db())
        try:
            expired = db.query(DispatchOffer).filter(
                DispatchOffer.status == "PENDING",
                DispatchOffer.expires_at <= datetime.utcnow(),
            ).all()
            for offer in expired:
                offer.status = "EXPIRED"
                db.commit()
                await dispatch_next(offer.order_id)
        finally:
            db.close()


@app.on_event("startup")
async def start_dispatch_worker():
    global worker_started
    if not worker_started:
        worker_started = True
        asyncio.create_task(dispatch_worker())


@app.post("/api/support/ask")
def support_ask(payload: SupportRequest, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    order = None
    if payload.order_id:
        order = db.get(CompetitionOrder, payload.order_id)
    elif actor.role == "customer":
        order = db.query(CompetitionOrder).filter(
            CompetitionOrder.customer_id == actor.id
        ).order_by(CompetitionOrder.created_at.desc()).first()
    question = payload.question.lower()
    if not order:
        return {"answer": "I could not find an order associated with this request.", "source": "order_lookup"}
    if "where" in question or "status" in question:
        location = ""
        if order.assigned_rider_id:
            rider = db.get(Actor, order.assigned_rider_id)
            if rider and rider.latitude is not None:
                location = f" The rider is near latitude {rider.latitude:.4f}, longitude {rider.longitude:.4f}."
        answer = f"Order {order.id} is currently {order.status}.{location}"
        return {"answer": answer, "order_id": order.id, "status": order.status, "source": "order_lookup"}
    if "late" in question or "delay" in question:
        reason = "No delay reason is available."
        if order.status in {"PLACED", "ACCEPTED"}:
            reason = "The restaurant is still processing or payment is pending."
        elif order.status == "READY" and not order.assigned_rider_id:
            reason = "A rider is being assigned."
        elif order.status == "PICKED_UP":
            reason = "The rider is currently transporting the order."
        return {"answer": f"{reason} Current status: {order.status}.", "order_id": order.id,
                "status": order.status, "delay_reason": reason, "source": "order_lookup"}
    return {"answer": f"Order {order.id} is currently {order.status}.", "order_id": order.id,
            "status": order.status, "source": "order_lookup"}


@app.post("/api/support/classify")
def classify_support(payload: dict, actor: Actor = Depends(require_roles("admin"))):
    text = str(payload.get("text", "")).lower()
    if "traffic" in text:
        reason = "TRAFFIC"
    elif "restaurant" in text or "prepar" in text:
        reason = "RESTAURANT_DELAY"
    elif "rider" in text or "driver" in text:
        reason = "RIDER_DELAY"
    else:
        reason = "UNKNOWN"
    return {"delay_reason": reason}
