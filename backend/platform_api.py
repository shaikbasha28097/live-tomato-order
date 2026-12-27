import os
import re
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from database import get_db
from models import (
    ActivityLog,
    Address,
    Category,
    Complaint,
    Customer,
    DeliveryVerification,
    Notification,
    Order,
    OrderItem,
    OrderStatus,
    OtpCode,
    Payment,
    Product,
    Restaurant,
    Review,
    Rider,
    RiderLocation,
    Seller,
    User,
    UserRole,
)
from security import (
    DEMO_OTP_RESPONSE,
    create_user_token,
    estimate_eta_minutes,
    generate_six_digit_code,
    get_current_user,
    get_optional_user,
    hash_password,
    hash_secret_code,
    haversine_km,
    parse_uuid,
    protect_pin_for_customer,
    require_roles,
    reveal_pin_for_customer,
    verify_password,
    verify_secret_code,
)
from websocket_manager import manager

router = APIRouter()

UPLOAD_DIR = Path(__file__).resolve().parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024

ACTIVE_ORDER_STATUSES = [
    OrderStatus.placed,
    OrderStatus.accepted,
    OrderStatus.preparing,
    OrderStatus.ready,
    OrderStatus.assigned,
    OrderStatus.picked_up,
    OrderStatus.out_for_delivery,
    OrderStatus.arrived,
]

CANCELLABLE_STATUSES = {
    OrderStatus.pending,
    OrderStatus.placed,
    OrderStatus.accepted,
    OrderStatus.preparing,
    OrderStatus.ready,
}


# ==================== HELPERS ====================
def log_activity(
    db: Session,
    action: str,
    entity_type: str,
    entity_id: Any = None,
    details: str | None = None,
    user: User | None = None,
    role: str | None = None,
):
    db.add(ActivityLog(
        actor_user_id=user.id if user else None,
        role=role or (user.role.value if user else "system"),
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id else None,
        details=details,
    ))


def push_notification(db: Session, user_id: uuid.UUID, title: str, message: str):
    db.add(Notification(user_id=user_id, title=title, message=message))


def _check_or_consume_otp(db: Session, phone: str, otp_code: str | None, purpose: str = "register") -> bool:
    if not otp_code:
        return False
    rec = (
        db.query(OtpCode)
        .filter(OtpCode.phone == phone, OtpCode.purpose == purpose)
        .order_by(OtpCode.created_at.desc())
        .first()
    )
    if not rec:
        raise HTTPException(400, "Please request an OTP first for this mobile number.")
    if rec.expires_at < datetime.utcnow():
        raise HTTPException(400, "OTP has expired. Please request a new OTP.")
    if rec.attempts >= 5:
        raise HTTPException(429, "Too many OTP attempts. Request a new OTP.")
    if rec.verified_at is not None and verify_secret_code(otp_code, rec.code_hash):
        return True
    if not verify_secret_code(otp_code, rec.code_hash):
        rec.attempts += 1
        db.commit()
        raise HTTPException(400, "Invalid OTP code.")
    rec.verified_at = datetime.utcnow()
    db.commit()
    return True


def serialize_user(user: User, db: Session) -> dict:
    data = {
        "id": str(user.id),
        "email": user.email,
        "phone": user.phone,
        "full_name": user.full_name,
        "role": user.role.value,
        "language": user.language,
        "phone_verified": user.phone_verified,
        "is_active": user.is_active,
        "is_suspended": user.is_suspended,
        "avatar_url": user.avatar_url,
        "created_at": user.created_at.isoformat(),
    }
    if user.role == UserRole.customer and user.customer:
        data["customer_id"] = str(user.customer.id)
        data["default_address"] = user.customer.default_address
    elif user.role in (UserRole.rider, UserRole.driver) and user.rider:
        r = user.rider
        data["rider_id"] = str(r.id)
        data["vehicle_type"] = r.vehicle_type
        data["vehicle_reg_number"] = r.vehicle_reg_number
        data["driving_licence"] = r.driving_licence
        data["personal_address"] = r.personal_address
        data["profile_photo_url"] = r.profile_photo_url
        data["is_online"] = r.is_online
        data["is_verified"] = r.is_verified
        data["rating"] = r.rating
        data["total_deliveries"] = r.total_deliveries
        data["total_earnings"] = round(r.total_earnings, 2)
    elif user.role == UserRole.seller and user.seller:
        s = user.seller
        data["seller_id"] = str(s.id)
        data["business_name"] = s.business_name
        data["fssai_number"] = s.fssai_number
        data["is_verified"] = s.is_verified
        rest = db.query(Restaurant).filter(Restaurant.seller_id == s.id).first()
        if rest:
            data["restaurant_id"] = str(rest.id)
            data["restaurant_name"] = rest.name
    return data


def serialize_product(p: Product) -> dict:
    return {
        "id": str(p.id),
        "restaurant_id": str(p.restaurant_id) if p.restaurant_id else None,
        "category_name": p.category_name,
        "name": p.name,
        "description": p.description or "",
        "price": float(p.price),
        "stock": p.stock,
        "image_url": p.image_url or "/images/biryani.jpg",
        "is_veg": p.is_veg,
        "is_bestseller": p.is_bestseller,
        "is_available": p.is_available and p.stock > 0,
        "in_stock": p.is_available,
        "rating": round(float(p.rating), 1),
    }


def serialize_restaurant(r: Restaurant, user_lat: float | None = None, user_lng: float | None = None) -> dict:
    dist = haversine_km(user_lat, user_lng, r.latitude, r.longitude) if (user_lat is not None and user_lng is not None) else 1.8
    eta = estimate_eta_minutes(dist, r.prep_time_mins)
    return {
        "id": str(r.id),
        "seller_id": str(r.seller_id),
        "name": r.name,
        "description": r.description or "",
        "category_name": r.category_name,
        "cuisines": [c.strip() for c in (r.cuisines or "").split(",") if c.strip()],
        "address": r.address,
        "locality": r.locality,
        "city": r.city,
        "image_url": r.image_url or "/images/biryani.jpg",
        "opening_time": r.opening_time,
        "closing_time": r.closing_time,
        "business_details": r.business_details or "",
        "latitude": r.latitude,
        "longitude": r.longitude,
        "is_open": r.is_open,
        "is_verified": r.is_verified,
        "is_pure_veg": r.is_pure_veg,
        "rating": round(float(r.rating), 1),
        "cost_for_two": r.cost_for_two,
        "prep_time_mins": r.prep_time_mins,
        "offer_headline": r.offer_headline or "",
        "distance_km": round(dist, 2),
        "eta_minutes": eta,
        "delivery_time": f"{max(10, eta - 3)}-{eta + 3} mins",
    }


def serialize_order(order: Order, db: Session, viewer_role: str = "public") -> dict:
    rest = db.get(Restaurant, order.restaurant_id) if order.restaurant_id else None
    cust = db.get(Customer, order.customer_id) if order.customer_id else None
    cust_user = db.get(User, cust.user_id) if cust else None
    rider = db.get(Rider, order.rider_id) if order.rider_id else None
    rider_user = db.get(User, rider.user_id) if rider else None

    rider_loc = None
    live_dist = None
    live_eta = order.estimated_minutes
    if rider and rider.last_latitude is not None and rider.last_longitude is not None:
        rider_loc = {
            "lat": rider.last_latitude,
            "lng": rider.last_longitude,
            "recorded_at": rider.last_ping_at.isoformat() if rider.last_ping_at else None,
        }
        live_dist = round(haversine_km(rider.last_latitude, rider.last_longitude, order.delivery_latitude, order.delivery_longitude), 2)
        live_eta = estimate_eta_minutes(live_dist, 0 if order.status in (OrderStatus.picked_up, OrderStatus.out_for_delivery, OrderStatus.arrived) else 8)

    verification = order.verification
    payload = {
        "id": str(order.id),
        "order_number": order.order_number,
        "status": order.status.value,
        "restaurant_id": str(order.restaurant_id) if order.restaurant_id else None,
        "restaurant_name": rest.name if rest else "Kitchen",
        "restaurant_address": rest.address if rest else "",
        "restaurant_locality": rest.locality if rest else "",
        "restaurant_image": rest.image_url if rest else "/images/biryani.jpg",
        "pickup": {
            "lat": rest.latitude if rest else 17.4319,
            "lng": rest.longitude if rest else 78.4092,
        },
        "customer_id": str(order.customer_id),
        "customer_name": cust_user.full_name if cust_user else "Customer",
        "customer_phone": cust_user.phone if (cust_user and viewer_role in ("admin", "rider", "seller")) else None,
        "delivery_address": order.delivery_address,
        "delivery": {
            "lat": order.delivery_latitude,
            "lng": order.delivery_longitude,
            "updated_at": order.delivery_location_updated_at.isoformat() if order.delivery_location_updated_at else None,
        },
        "rider": {
            "id": str(rider.id),
            "name": rider_user.full_name if rider_user else "Delivery Partner",
            "phone": rider_user.phone if rider_user else "",
            "rating": rider.rating,
            "vehicle_type": rider.vehicle_type,
            "vehicle_reg_number": rider.vehicle_reg_number,
            "location": rider_loc,
        } if rider else None,
        "rider_location": rider_loc,
        "distance_km": live_dist if live_dist is not None else round(order.distance_km, 2),
        "eta_minutes": live_eta,
        "subtotal": round(order.subtotal, 2),
        "delivery_fee": round(order.delivery_fee, 2),
        "tax_amount": round(order.tax_amount, 2),
        "discount_amount": round(order.discount_amount, 2),
        "total": round(order.total_amount, 2),
        "payment_method": order.payment_method,
        "payment_status": order.payment_status,
        "cooking_note": order.cooking_note or "",
        "no_contact": order.no_contact,
        "cancellation_reason": order.cancellation_reason,
        "pin_verified": bool(verification and verification.verified_at),
        "items": [
            {
                "id": str(item.id),
                "product_id": str(item.product_id),
                "name": item.product_name,
                "is_veg": item.is_veg,
                "qty": item.quantity,
                "price": float(item.unit_price),
            }
            for item in order.items
        ],
        "created_at": order.created_at.isoformat(),
        "updated_at": order.updated_at.isoformat(),
    }

    # STRICT SECURITY RULE: Delivery PIN is NEVER exposed to riders, sellers, or public viewers!
    if viewer_role == "customer":
        payload["delivery_pin"] = reveal_pin_for_customer(order.customer_pin_encrypted)
    return payload


def find_best_riders(db: Session, rest: Restaurant, limit: int = 5) -> list[tuple[float, Rider]]:
    riders = db.query(Rider).filter(Rider.is_online.is_(True)).all()
    ranked: list[tuple[float, Rider]] = []
    for r in riders:
        user = db.get(User, r.user_id)
        if not user or not user.is_active or user.is_suspended:
            continue
        workload = db.query(Order).filter(
            Order.rider_id == r.id,
            Order.status.in_([OrderStatus.assigned, OrderStatus.picked_up, OrderStatus.out_for_delivery, OrderStatus.arrived]),
        ).count()
        if workload >= 3:
            continue
        dist = haversine_km(r.last_latitude or rest.latitude, r.last_longitude or rest.longitude, rest.latitude, rest.longitude)
        score = dist + (workload * 2.0) - (r.rating * 0.25) - (0.5 if r.is_verified else 0.0)
        ranked.append((score, r))
    ranked.sort(key=lambda pair: pair[0])
    return ranked[:limit]


async def broadcast_order_update(order: Order, db: Session, event_type: str, extra: dict | None = None):
    base = {
        "type": event_type,
        "order_id": str(order.id),
        "order_number": order.order_number,
        "status": order.status.value,
        "timestamp": datetime.utcnow().isoformat(),
        **(extra or {}),
    }
    await manager.broadcast(f"order:{order.id}", base)
    if order.restaurant_id:
        await manager.broadcast(f"seller:{order.restaurant_id}", base)
    if order.rider_id:
        await manager.broadcast(f"rider:{order.rider_id}", base)
    await manager.broadcast("admin:live", base)


# ==================== PYDANTIC SCHEMAS ====================
class OtpSendRequest(BaseModel):
    phone: str = Field(min_length=7, max_length=20)
    purpose: str = "register"


class OtpVerifyRequest(BaseModel):
    phone: str = Field(min_length=7, max_length=20)
    otp_code: str = Field(pattern=r"^\d{6}$")
    purpose: str = "register"


class CustomerRegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: str = Field(min_length=5, max_length=255)
    phone: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=6, max_length=128)
    address: str = Field(min_length=3)
    city: str = "Hyderabad"
    latitude: float = 17.4319
    longitude: float = 78.4092
    otp_code: str | None = None
    language: str = "en"


class RiderRegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: str = Field(min_length=5, max_length=255)
    phone: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=6, max_length=128)
    personal_address: str = Field(min_length=3)
    profile_photo_url: str | None = None
    vehicle_type: str = "bike"
    vehicle_reg_number: str = Field(min_length=4, max_length=40)
    driving_licence: str = Field(min_length=4, max_length=80)
    latitude: float = 17.4319
    longitude: float = 78.4092
    otp_code: str | None = None


class SellerRegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=150)
    email: str = Field(min_length=5, max_length=255)
    phone: str = Field(min_length=7, max_length=20)
    password: str = Field(min_length=6, max_length=128)
    restaurant_name: str = Field(min_length=2, max_length=200)
    restaurant_address: str = Field(min_length=4)
    locality: str = "Jubilee Hills"
    city: str = "Hyderabad"
    category_name: str = "Biryani"
    cuisines: str = "Indian, Fast Food"
    opening_time: str = "09:00"
    closing_time: str = "23:00"
    business_details: str | None = None
    fssai_number: str | None = None
    restaurant_image_url: str | None = None
    latitude: float = 17.4319
    longitude: float = 78.4092
    otp_code: str | None = None


class LoginV1Request(BaseModel):
    identifier: str | None = None
    email: str | None = None
    phone: str | None = None
    password: str


class AddressCreateRequest(BaseModel):
    label: str = "Home"
    line1: str = Field(min_length=3)
    city: str = "Hyderabad"
    pincode: str | None = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    is_default: bool = False


class OrderItemInput(BaseModel):
    product_id: str
    qty: int = Field(ge=1, le=20)


class CreateOrderV1Request(BaseModel):
    restaurant_id: str
    items: list[OrderItemInput] = Field(min_length=1)
    delivery_address: str = Field(min_length=3)
    delivery_lat: float = Field(ge=-90, le=90)
    delivery_lng: float = Field(ge=-180, le=180)
    address_id: str | None = None
    payment_method: str = "cod"  # cod | online
    cooking_note: str | None = None
    no_contact: bool = True
    coupon_code: str | None = None


class LocationUpdateRequest(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    address: str | None = None
    heading: float | None = None


class CancelRequest(BaseModel):
    reason: str = "Cancelled by customer"


class ReviewRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = None


class ComplaintRequest(BaseModel):
    order_id: str | None = None
    subject: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=5)


class ProductCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    category_name: str = "Recommended"
    description: str | None = ""
    price: float = Field(gt=0)
    stock: int = Field(ge=0, default=20)
    image_url: str | None = None
    is_veg: bool = True
    is_bestseller: bool = False
    is_available: bool = True


class ProductUpdateRequest(BaseModel):
    name: str | None = None
    category_name: str | None = None
    description: str | None = None
    price: float | None = Field(default=None, gt=0)
    stock: int | None = Field(default=None, ge=0)
    image_url: str | None = None
    is_veg: bool | None = None
    is_bestseller: bool | None = None
    is_available: bool | None = None


class RestaurantUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    address: str | None = None
    locality: str | None = None
    category_name: str | None = None
    cuisines: str | None = None
    image_url: str | None = None
    opening_time: str | None = None
    closing_time: str | None = None
    business_details: str | None = None
    is_open: bool | None = None
    prep_time_mins: int | None = Field(default=None, ge=5, le=120)
    offer_headline: str | None = None


class RiderAvailabilityRequest(BaseModel):
    is_online: bool
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)


class PinVerifyRequest(BaseModel):
    pin: str = Field(pattern=r"^\d{6}$")


class VoiceQueryRequest(BaseModel):
    text: str = Field(min_length=1)
    language: str = "en"  # en | hi | te
    lat: float | None = 17.4319
    lng: float | None = 78.4092
    order_id: str | None = None


class ResolveComplaintRequest(BaseModel):
    resolution: str = Field(min_length=3)


class UserStatusRequest(BaseModel):
    is_suspended: bool


class VerifyAccountRequest(BaseModel):
    is_verified: bool


# ==================== AUTH & OTP ====================
@router.post("/api/v1/auth/otp/send")
def send_otp(payload: OtpSendRequest, db: Session = Depends(get_db)):
    phone = re.sub(r"[^\d+]", "", payload.phone)
    code = generate_six_digit_code()
    db.add(OtpCode(
        phone=phone,
        purpose=payload.purpose,
        code_hash=hash_secret_code(code),
        expires_at=datetime.utcnow() + timedelta(minutes=5),
    ))
    db.commit()
    res: dict[str, Any] = {
        "sent": True,
        "phone": phone,
        "expires_in_seconds": 300,
        "message": "OTP generated (expires in 5 minutes).",
    }
    if DEMO_OTP_RESPONSE:
        res["dev_otp"] = code
    return res


@router.post("/api/v1/auth/otp/verify")
def verify_otp_endpoint(payload: OtpVerifyRequest, db: Session = Depends(get_db)):
    phone = re.sub(r"[^\d+]", "", payload.phone)
    _check_or_consume_otp(db, phone, payload.otp_code, payload.purpose)
    return {"verified": True, "phone": phone}


@router.post("/api/v1/auth/register/customer")
def register_customer_v1(payload: CustomerRegisterRequest, db: Session = Depends(get_db)):
    phone = re.sub(r"[^\d+]", "", payload.phone)
    if db.query(User).filter(or_(User.email == payload.email.lower(), User.phone == phone)).first():
        raise HTTPException(409, "An account with this email or mobile number already exists.")
    verified = _check_or_consume_otp(db, phone, payload.otp_code, "register")
    user = User(
        email=payload.email.lower(),
        phone=phone,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=UserRole.customer,
        phone_verified=verified,
        language=payload.language,
    )
    db.add(user)
    db.flush()
    customer = Customer(user_id=user.id, default_address=payload.address)
    db.add(customer)
    db.flush()
    db.add(Address(
        customer_id=customer.id,
        label="Home",
        line1=payload.address,
        city=payload.city,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_default=True,
    ))
    log_activity(db, "customer_registered", "user", user.id, f"{user.full_name} registered", user)
    db.commit()
    db.refresh(user)
    return {"access_token": create_user_token(user), "token_type": "bearer", "user": serialize_user(user, db)}


@router.post("/api/v1/auth/register/rider")
def register_rider_v1(payload: RiderRegisterRequest, db: Session = Depends(get_db)):
    phone = re.sub(r"[^\d+]", "", payload.phone)
    if db.query(User).filter(or_(User.email == payload.email.lower(), User.phone == phone)).first():
        raise HTTPException(409, "An account with this email or mobile number already exists.")
    verified = _check_or_consume_otp(db, phone, payload.otp_code, "register")
    user = User(
        email=payload.email.lower(),
        phone=phone,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=UserRole.rider,
        phone_verified=verified,
        avatar_url=payload.profile_photo_url,
    )
    db.add(user)
    db.flush()
    rider = Rider(
        user_id=user.id,
        personal_address=payload.personal_address,
        profile_photo_url=payload.profile_photo_url,
        vehicle_type=payload.vehicle_type,
        vehicle_reg_number=payload.vehicle_reg_number.upper(),
        driving_licence=payload.driving_licence.upper(),
        is_online=False,
        is_verified=False,
        last_latitude=payload.latitude,
        last_longitude=payload.longitude,
        last_ping_at=datetime.utcnow(),
    )
    db.add(rider)
    db.flush()
    db.add(RiderLocation(rider_id=rider.id, latitude=payload.latitude, longitude=payload.longitude))
    log_activity(db, "rider_registered", "rider", rider.id, f"{user.full_name} ({rider.vehicle_reg_number}) pending verification", user)
    db.commit()
    db.refresh(user)
    return {"access_token": create_user_token(user), "token_type": "bearer", "user": serialize_user(user, db)}


@router.post("/api/v1/auth/register/seller")
def register_seller_v1(payload: SellerRegisterRequest, db: Session = Depends(get_db)):
    phone = re.sub(r"[^\d+]", "", payload.phone)
    if db.query(User).filter(or_(User.email == payload.email.lower(), User.phone == phone)).first():
        raise HTTPException(409, "An account with this email or mobile number already exists.")
    verified = _check_or_consume_otp(db, phone, payload.otp_code, "register")
    user = User(
        email=payload.email.lower(),
        phone=phone,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=UserRole.seller,
        phone_verified=verified,
    )
    db.add(user)
    db.flush()
    seller = Seller(
        user_id=user.id,
        business_name=payload.restaurant_name,
        business_details=payload.business_details,
        fssai_number=payload.fssai_number,
        is_verified=False,
    )
    db.add(seller)
    db.flush()
    rest = Restaurant(
        seller_id=seller.id,
        name=payload.restaurant_name.strip(),
        category_name=payload.category_name,
        cuisines=payload.cuisines,
        address=payload.restaurant_address,
        locality=payload.locality,
        city=payload.city,
        image_url=payload.restaurant_image_url or "/images/biryani.jpg",
        opening_time=payload.opening_time,
        closing_time=payload.closing_time,
        business_details=payload.business_details,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_open=True,
        is_verified=False,
    )
    db.add(rest)
    db.flush()
    log_activity(db, "seller_registered", "restaurant", rest.id, f"{rest.name} registered pending verification", user)
    db.commit()
    db.refresh(user)
    return {"access_token": create_user_token(user), "token_type": "bearer", "user": serialize_user(user, db)}


@router.post("/api/v1/auth/login")
@router.post("/api/auth/login")
def login_v1(payload: LoginV1Request, db: Session = Depends(get_db)):
    ident = (payload.identifier or payload.email or payload.phone or "").strip()
    if not ident:
        raise HTTPException(422, "Email or mobile number is required")
    user = (
        db.query(User)
        .filter(or_(User.email == ident.lower(), User.phone == re.sub(r"[^\d+]", "", ident)))
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(401, "Invalid email/phone or password")
    if not user.is_active:
        raise HTTPException(401, "Account is deactivated")
    if user.is_suspended:
        raise HTTPException(403, "Account is suspended by admin")
    log_activity(db, "user_login", "user", user.id, f"{user.email} signed in", user)
    db.commit()
    return {"access_token": create_user_token(user), "token_type": "bearer", "role": user.role.value, "user": serialize_user(user, db)}


@router.post("/api/v1/auth/logout")
def logout_v1(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    log_activity(db, "user_logout", "user", user.id, f"{user.email} signed out", user)
    db.commit()
    return {"logged_out": True}


@router.get("/api/v1/auth/me")
def me_v1(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return serialize_user(user, db)


# ==================== IMAGE UPLOAD ====================
@router.post("/api/v1/uploads/image")
async def upload_image(file: UploadFile = File(...)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(422, "Only JPG, PNG, WebP, or GIF images are allowed.")
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image must be 5 MB or smaller.")
    filename = f"{uuid.uuid4().hex}{ext}"
    dest = UPLOAD_DIR / filename
    dest.write_bytes(content)
    return {"url": f"/uploads/{filename}", "filename": filename, "size": len(content)}


# ==================== CATALOG, SEARCH & AI RECOMMENDATIONS ====================
@router.get("/api/v1/categories")
def list_categories(db: Session = Depends(get_db)):
    cats = db.query(Category).all()
    return [{"id": str(c.id), "name": c.name, "image_url": c.image_url or "/images/biryani.jpg"} for c in cats]


@router.get("/api/v1/restaurants")
def list_restaurants(
    lat: float | None = Query(default=17.4319),
    lng: float | None = Query(default=78.4092),
    search: str = Query(default=""),
    category: str = Query(default=""),
    veg_only: bool = Query(default=False),
    min_rating: float = Query(default=0.0),
    sort: str = Query(default="distance"),
    db: Session = Depends(get_db),
):
    rows = db.query(Restaurant).all()
    items = [serialize_restaurant(r, lat, lng) for r in rows]
    q = search.strip().lower()
    cat = category.strip().lower()

    if q:
        matched_ids = {
            str(p.restaurant_id)
            for p in db.query(Product).filter(Product.name.ilike(f"%{q}%")).all()
            if p.restaurant_id
        }
        items = [
            r for r in items
            if q in r["name"].lower()
            or q in r["category_name"].lower()
            or q in " ".join(r["cuisines"]).lower()
            or q in r["locality"].lower()
            or r["id"] in matched_ids
        ]
    if cat:
        items = [
            r for r in items
            if cat in r["category_name"].lower() or any(cat in c.lower() for c in r["cuisines"])
        ]
    if veg_only:
        items = [r for r in items if r["is_pure_veg"]]
    if min_rating > 0:
        items = [r for r in items if r["rating"] >= min_rating]

    if sort == "rating":
        items.sort(key=lambda x: (-x["rating"], x["distance_km"]))
    elif sort == "delivery":
        items.sort(key=lambda x: x["eta_minutes"])
    elif sort == "cost_low":
        items.sort(key=lambda x: x["cost_for_two"])
    else:
        items.sort(key=lambda x: (not x["is_open"], x["distance_km"]))
    return items


@router.get("/api/v1/restaurants/{restaurant_id}")
def get_restaurant_detail(
    restaurant_id: str,
    lat: float | None = Query(default=17.4319),
    lng: float | None = Query(default=78.4092),
    db: Session = Depends(get_db),
):
    rid = parse_uuid(restaurant_id, "restaurant_id")
    rest = db.get(Restaurant, rid)
    if not rest:
        raise HTTPException(404, "Restaurant not found")
    products = db.query(Product).filter(Product.restaurant_id == rest.id).order_by(Product.category_name, Product.name).all()
    data = serialize_restaurant(rest, lat, lng)
    data["products"] = [serialize_product(p) for p in products]
    reviews = db.query(Review).filter(Review.restaurant_id == rest.id).order_by(desc(Review.created_at)).limit(10).all()
    data["reviews"] = [{"id": str(rv.id), "rating": rv.rating, "comment": rv.comment, "created_at": rv.created_at.isoformat()} for rv in reviews]
    return data


@router.get("/api/v1/search")
def search_all(
    q: str = Query(default=""),
    lat: float | None = Query(default=17.4319),
    lng: float | None = Query(default=78.4092),
    db: Session = Depends(get_db),
):
    term = q.strip().lower()
    if not term:
        return {"restaurants": [], "products": []}
    restaurants = [
        serialize_restaurant(r, lat, lng)
        for r in db.query(Restaurant).all()
        if term in r.name.lower() or term in (r.cuisines or "").lower() or term in (r.locality or "").lower()
    ]
    products = []
    for p in db.query(Product).filter(or_(Product.name.ilike(f"%{term}%"), Product.description.ilike(f"%{term}%"), Product.category_name.ilike(f"%{term}%"))).limit(30).all():
        if not p.restaurant_id:
            continue
        r = db.get(Restaurant, p.restaurant_id)
        if not r:
            continue
        pd = serialize_product(p)
        pd["restaurant_name"] = r.name
        pd["restaurant_rating"] = r.rating
        pd["restaurant_eta"] = serialize_restaurant(r, lat, lng)["delivery_time"]
        products.append(pd)
    return {"restaurants": restaurants, "products": products}


@router.get("/api/v1/ai/recommendations")
def ai_recommendations(
    lat: float = Query(default=17.4319),
    lng: float = Query(default=78.4092),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    preferred_cats: set[str] = set()
    if user and user.role == UserRole.customer and user.customer:
        past_orders = db.query(Order).filter(Order.customer_id == user.customer.id).limit(10).all()
        for o in past_orders:
            if o.restaurant_id:
                r = db.get(Restaurant, o.restaurant_id)
                if r:
                    preferred_cats.add(r.category_name.lower())

    ranked = []
    for r in db.query(Restaurant).all():
        data = serialize_restaurant(r, lat, lng)
        score = (r.rating * 1.6) - (data["distance_km"] * 0.45) + (1.2 if r.is_open else -3.0)
        reason = "Highly rated near you"
        if r.category_name.lower() in preferred_cats:
            score += 1.5
            reason = f"Matches your love for {r.category_name}"
        elif data["distance_km"] < 1.5:
            reason = f"Superfast • Only {data['distance_km']} km away"
        data["recommendation_score"] = round(score, 2)
        data["reason"] = reason
        ranked.append(data)
    ranked.sort(key=lambda x: -x["recommendation_score"])
    return ranked[:6]


# ==================== ADDRESSES ====================
@router.get("/api/v1/addresses")
def list_addresses(user: User = Depends(require_roles(UserRole.customer)), db: Session = Depends(get_db)):
    rows = db.query(Address).filter(Address.customer_id == user.customer.id).order_by(desc(Address.is_default), desc(Address.created_at)).all()
    return [
        {
            "id": str(a.id),
            "label": a.label,
            "line1": a.line1,
            "city": a.city,
            "pincode": a.pincode,
            "latitude": a.latitude,
            "longitude": a.longitude,
            "is_default": a.is_default,
        }
        for a in rows
    ]


@router.post("/api/v1/addresses")
def create_address(payload: AddressCreateRequest, user: User = Depends(require_roles(UserRole.customer)), db: Session = Depends(get_db)):
    if payload.is_default:
        db.query(Address).filter(Address.customer_id == user.customer.id).update({"is_default": False})
    addr = Address(
        customer_id=user.customer.id,
        label=payload.label,
        line1=payload.line1,
        city=payload.city,
        pincode=payload.pincode,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_default=payload.is_default,
    )
    db.add(addr)
    db.commit()
    db.refresh(addr)
    return {
        "id": str(addr.id),
        "label": addr.label,
        "line1": addr.line1,
        "city": addr.city,
        "latitude": addr.latitude,
        "longitude": addr.longitude,
        "is_default": addr.is_default,
    }


@router.delete("/api/v1/addresses/{address_id}")
def delete_address(address_id: str, user: User = Depends(require_roles(UserRole.customer)), db: Session = Depends(get_db)):
    aid = parse_uuid(address_id, "address_id")
    addr = db.get(Address, aid)
    if not addr or addr.customer_id != user.customer.id:
        raise HTTPException(404, "Address not found")
    db.delete(addr)
    db.commit()
    return {"deleted": True}


# ==================== CUSTOMER ORDERS, LOCATION & PIN ====================
@router.post("/api/v1/orders")
async def create_order_v1(
    payload: CreateOrderV1Request,
    user: User = Depends(require_roles(UserRole.customer)),
    db: Session = Depends(get_db),
):
    rid = parse_uuid(payload.restaurant_id, "restaurant_id")
    rest = db.get(Restaurant, rid)
    if not rest:
        raise HTTPException(404, "Restaurant not found")
    if not rest.is_open:
        raise HTTPException(409, "This restaurant is currently closed.")

    subtotal = 0.0
    resolved_items: list[tuple[Product, int]] = []
    for entry in payload.items:
        pid = parse_uuid(entry.product_id, "product_id")
        prod = db.get(Product, pid)
        if not prod or prod.restaurant_id != rest.id:
            raise HTTPException(404, f"Product not found in {rest.name}")
        if not prod.is_available or prod.stock < entry.qty:
            raise HTTPException(409, f"{prod.name} is out of stock or insufficient quantity.")
        subtotal += float(prod.price) * entry.qty
        resolved_items.append((prod, entry.qty))

    delivery_fee = 0.0 if subtotal >= 499 else 39.0
    discount = 0.0
    code = (payload.coupon_code or "").upper()
    if code == "SWIFTFIRST" and subtotal >= 149:
        discount = min(round(subtotal * 0.5, 2), 100.0)
    elif code == "FLAT125" and subtotal >= 399:
        discount = 125.0
    elif code == "FREEDEL" and subtotal >= 199:
        discount = delivery_fee
    elif code == "SAVE75" and subtotal >= 249:
        discount = 75.0

    tax = round(subtotal * 0.05, 2)
    total = max(0.0, round(subtotal + delivery_fee + tax - discount, 2))
    dist_km = round(haversine_km(rest.latitude, rest.longitude, payload.delivery_lat, payload.delivery_lng), 2)
    eta_mins = estimate_eta_minutes(dist_km, rest.prep_time_mins)
    delivery_pin = generate_six_digit_code()

    payment_method = payload.payment_method.lower()
    if payment_method not in ("cod", "online"):
        payment_method = "cod"
    payment_status = "paid" if payment_method == "online" else "pending"

    order = Order(
        customer_id=user.customer.id,
        restaurant_id=rest.id,
        status=OrderStatus.placed,
        subtotal=subtotal,
        delivery_fee=delivery_fee,
        tax_amount=tax,
        discount_amount=discount,
        total_amount=total,
        payment_method=payment_method,
        payment_status=payment_status,
        cooking_note=payload.cooking_note,
        no_contact=payload.no_contact,
        delivery_address=payload.delivery_address,
        delivery_latitude=payload.delivery_lat,
        delivery_longitude=payload.delivery_lng,
        estimated_minutes=eta_mins,
        distance_km=dist_km,
        customer_pin_encrypted=protect_pin_for_customer(delivery_pin),
    )
    db.add(order)
    db.flush()

    for prod, qty in resolved_items:
        db.add(OrderItem(
            order_id=order.id,
            product_id=prod.id,
            product_name=prod.name,
            is_veg=prod.is_veg,
            quantity=qty,
            unit_price=float(prod.price),
        ))
        prod.stock = max(0, prod.stock - qty)

    db.add(DeliveryVerification(
        order_id=order.id,
        pin_hash=hash_secret_code(delivery_pin),
        expires_at=datetime.utcnow() + timedelta(hours=4),
        attempts=0,
        max_attempts=5,
    ))

    db.add(Payment(
        order_id=order.id,
        provider="razorpay_sim" if payment_method == "online" else "cod",
        method=payment_method,
        status=payment_status,
        amount=total,
        transaction_ref=f"TXN-{uuid.uuid4().hex[:10].upper()}" if payment_method == "online" else None,
        paid_at=datetime.utcnow() if payment_method == "online" else None,
    ))

    # Notify seller owner & customer
    seller = db.get(Seller, rest.seller_id)
    if seller:
        push_notification(db, seller.user_id, f"New Order {order.order_number}", f"₹{total} order from {user.full_name}")
    push_notification(db, user.id, f"Order {order.order_number} Placed", f"Share delivery PIN {delivery_pin} ONLY with your rider at delivery.")
    log_activity(db, "order_placed", "order", order.id, f"{order.order_number} • ₹{total} ({payment_method})", user)
    db.commit()
    db.refresh(order)

    await broadcast_order_update(order, db, "order_placed", {"total": total, "restaurant_name": rest.name})
    return serialize_order(order, db, viewer_role="customer")


@router.get("/api/v1/orders")
def list_my_orders(user: User = Depends(require_roles(UserRole.customer)), db: Session = Depends(get_db)):
    rows = db.query(Order).filter(Order.customer_id == user.customer.id).order_by(desc(Order.created_at)).all()
    return [serialize_order(o, db, viewer_role="customer") for o in rows]


@router.get("/api/v1/orders/{order_id}")
def get_order_v1(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order:
        raise HTTPException(404, "Order not found")

    if user.role == UserRole.customer:
        if not user.customer or order.customer_id != user.customer.id:
            raise HTTPException(403, "Not your order")
        return serialize_order(order, db, viewer_role="customer")
    if user.role == UserRole.seller:
        rest = db.get(Restaurant, order.restaurant_id) if order.restaurant_id else None
        if not user.seller or not rest or rest.seller_id != user.seller.id:
            raise HTTPException(403, "Not your restaurant order")
        return serialize_order(order, db, viewer_role="seller")
    if user.role in (UserRole.rider, UserRole.driver):
        if not user.rider or (order.rider_id != user.rider.id and order.status != OrderStatus.ready):
            raise HTTPException(403, "Not authorized to view this order")
        return serialize_order(order, db, viewer_role="rider")
    if user.role == UserRole.admin:
        return serialize_order(order, db, viewer_role="admin")
    raise HTTPException(403, "Forbidden")


@router.post("/api/v1/orders/{order_id}/cancel")
async def cancel_order_v1(
    order_id: str,
    payload: CancelRequest,
    user: User = Depends(require_roles(UserRole.customer)),
    db: Session = Depends(get_db),
):
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.customer_id != user.customer.id:
        raise HTTPException(404, "Order not found")
    if order.status not in CANCELLABLE_STATUSES:
        raise HTTPException(409, f"Cannot cancel order in {order.status.value} stage.")
    order.status = OrderStatus.cancelled
    order.cancellation_reason = payload.reason
    order.updated_at = datetime.utcnow()
    log_activity(db, "order_cancelled", "order", order.id, f"{order.order_number}: {payload.reason}", user)
    db.commit()
    db.refresh(order)
    await broadcast_order_update(order, db, "order_cancelled", {"reason": payload.reason})
    return serialize_order(order, db, viewer_role="customer")


@router.patch("/api/v1/orders/{order_id}/location")
async def update_order_delivery_location(
    order_id: str,
    payload: LocationUpdateRequest,
    user: User = Depends(require_roles(UserRole.customer)),
    db: Session = Depends(get_db),
):
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.customer_id != user.customer.id:
        raise HTTPException(404, "Order not found")
    if order.status in (OrderStatus.delivered, OrderStatus.cancelled):
        raise HTTPException(409, "Cannot change delivery location for completed/cancelled order.")

    order.delivery_latitude = payload.lat
    order.delivery_longitude = payload.lng
    if payload.address:
        order.delivery_address = payload.address
    order.delivery_location_updated_at = datetime.utcnow()

    # Recalculate live distance & ETA from rider (or restaurant)
    origin_lat, origin_lng = payload.lat, payload.lng
    if order.rider_id:
        rider = db.get(Rider, order.rider_id)
        if rider and rider.last_latitude is not None:
            origin_lat, origin_lng = rider.last_latitude, rider.last_longitude
            push_notification(db, rider.user_id, "Customer Updated Location", f"Order {order.order_number} drop pin changed.")
    elif order.restaurant_id:
        rest = db.get(Restaurant, order.restaurant_id)
        if rest:
            origin_lat, origin_lng = rest.latitude, rest.longitude

    dist = round(haversine_km(origin_lat, origin_lng, payload.lat, payload.lng), 2)
    order.distance_km = dist
    order.estimated_minutes = estimate_eta_minutes(dist, 0 if order.rider_id else 10)
    log_activity(db, "customer_location_updated", "order", order.id, f"New drop ({payload.lat:.4f}, {payload.lng:.4f}) • {dist} km", user)
    db.commit()
    db.refresh(order)

    await broadcast_order_update(order, db, "customer_location_updated", {
        "delivery": {
            "lat": order.delivery_latitude,
            "lng": order.delivery_longitude,
            "address": order.delivery_address,
            "updated_at": order.delivery_location_updated_at.isoformat(),
        },
        "distance_km": order.distance_km,
        "eta_minutes": order.estimated_minutes,
    })
    return serialize_order(order, db, viewer_role="customer")


@router.post("/api/v1/orders/{order_id}/review")
def review_order(order_id: str, payload: ReviewRequest, user: User = Depends(require_roles(UserRole.customer)), db: Session = Depends(get_db)):
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.customer_id != user.customer.id:
        raise HTTPException(404, "Order not found")
    if order.status != OrderStatus.delivered:
        raise HTTPException(409, "Only delivered orders can be reviewed.")
    existing = db.query(Review).filter(Review.order_id == order.id).first()
    if existing:
        raise HTTPException(409, "Order already reviewed.")
    rv = Review(
        order_id=order.id,
        customer_id=user.customer.id,
        restaurant_id=order.restaurant_id,
        rating=payload.rating,
        comment=payload.comment,
    )
    db.add(rv)
    if order.restaurant_id:
        rest = db.get(Restaurant, order.restaurant_id)
        if rest:
            all_ratings = [x.rating for x in db.query(Review).filter(Review.restaurant_id == rest.id).all()] + [payload.rating]
            rest.rating = round(sum(all_ratings) / len(all_ratings), 1)
    db.commit()
    return {"saved": True, "rating": payload.rating}


@router.post("/api/v1/complaints")
def create_complaint(payload: ComplaintRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    oid = parse_uuid(payload.order_id, "order_id") if payload.order_id else None
    comp = Complaint(user_id=user.id, order_id=oid, subject=payload.subject, message=payload.message)
    db.add(comp)
    log_activity(db, "complaint_created", "complaint", None, payload.subject, user)
    db.commit()
    db.refresh(comp)
    return {"id": str(comp.id), "status": comp.status}


@router.get("/api/v1/notifications")
def list_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Notification).filter(Notification.user_id == user.id).order_by(desc(Notification.created_at)).limit(30).all()
    return [{"id": str(n.id), "title": n.title, "message": n.message, "read": n.read, "created_at": n.created_at.isoformat()} for n in rows]


# ==================== SELLER APIS ====================
def _get_seller_restaurant(user: User, db: Session) -> Restaurant:
    rest = db.query(Restaurant).filter(Restaurant.seller_id == user.seller.id).first()
    if not rest:
        raise HTTPException(404, "Restaurant not found for this seller account.")
    return rest


@router.get("/api/v1/seller/dashboard")
def seller_dashboard(user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    rest = _get_seller_restaurant(user, db)
    all_orders = db.query(Order).filter(Order.restaurant_id == rest.id).order_by(desc(Order.created_at)).all()
    new_cnt = sum(1 for o in all_orders if o.status in (OrderStatus.placed, OrderStatus.pending))
    prep_cnt = sum(1 for o in all_orders if o.status in (OrderStatus.accepted, OrderStatus.preparing))
    ready_cnt = sum(1 for o in all_orders if o.status in (OrderStatus.ready, OrderStatus.assigned))
    sales = sum(o.total_amount for o in all_orders if o.status != OrderStatus.cancelled)
    return {
        "restaurant": serialize_restaurant(rest),
        "is_verified": user.seller.is_verified,
        "kpis": {
            "new_orders": new_cnt,
            "preparing": prep_cnt,
            "ready": ready_cnt,
            "total_orders": len(all_orders),
            "sales": round(sales, 2),
        },
        "orders": [serialize_order(o, db, viewer_role="seller") for o in all_orders[:40]],
    }


@router.patch("/api/v1/seller/restaurant")
def update_seller_restaurant(
    payload: RestaurantUpdateRequest,
    user: User = Depends(require_roles(UserRole.seller)),
    db: Session = Depends(get_db),
):
    rest = _get_seller_restaurant(user, db)
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(rest, field, val)
    log_activity(db, "restaurant_updated", "restaurant", rest.id, f"{rest.name} open={rest.is_open}", user)
    db.commit()
    db.refresh(rest)
    return serialize_restaurant(rest)


@router.get("/api/v1/seller/products")
def seller_list_products(user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    rest = _get_seller_restaurant(user, db)
    rows = db.query(Product).filter(Product.restaurant_id == rest.id).order_by(desc(Product.created_at)).all()
    return [serialize_product(p) for p in rows]


@router.post("/api/v1/seller/products")
def seller_create_product(
    payload: ProductCreateRequest,
    user: User = Depends(require_roles(UserRole.seller)),
    db: Session = Depends(get_db),
):
    rest = _get_seller_restaurant(user, db)
    cat = db.query(Category).filter(Category.name == payload.category_name).first()
    prod = Product(
        restaurant_id=rest.id,
        category_id=cat.id if cat else None,
        category_name=payload.category_name,
        name=payload.name,
        description=payload.description,
        price=payload.price,
        stock=payload.stock,
        image_url=payload.image_url or rest.image_url or "/images/biryani.jpg",
        is_veg=payload.is_veg,
        is_bestseller=payload.is_bestseller,
        is_available=payload.is_available,
    )
    db.add(prod)
    log_activity(db, "product_created", "product", None, f"{prod.name} (₹{prod.price})", user)
    db.commit()
    db.refresh(prod)
    return serialize_product(prod)


@router.patch("/api/v1/seller/products/{product_id}")
def seller_update_product(
    product_id: str,
    payload: ProductUpdateRequest,
    user: User = Depends(require_roles(UserRole.seller)),
    db: Session = Depends(get_db),
):
    rest = _get_seller_restaurant(user, db)
    pid = parse_uuid(product_id, "product_id")
    prod = db.get(Product, pid)
    if not prod or prod.restaurant_id != rest.id:
        raise HTTPException(404, "Product not found")
    for field, val in payload.model_dump(exclude_none=True).items():
        setattr(prod, field, val)
    db.commit()
    db.refresh(prod)
    return serialize_product(prod)


@router.delete("/api/v1/seller/products/{product_id}")
def seller_delete_product(
    product_id: str,
    user: User = Depends(require_roles(UserRole.seller)),
    db: Session = Depends(get_db),
):
    rest = _get_seller_restaurant(user, db)
    pid = parse_uuid(product_id, "product_id")
    prod = db.get(Product, pid)
    if not prod or prod.restaurant_id != rest.id:
        raise HTTPException(404, "Product not found")
    db.delete(prod)
    db.commit()
    return {"deleted": True}


@router.get("/api/v1/seller/orders")
def seller_orders(user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    rest = _get_seller_restaurant(user, db)
    rows = db.query(Order).filter(Order.restaurant_id == rest.id).order_by(desc(Order.created_at)).all()
    return [serialize_order(o, db, viewer_role="seller") for o in rows]


async def _seller_transition_order(order_id: str, user: User, db: Session, allowed_from: set[OrderStatus], target: OrderStatus, event_name: str):
    rest = _get_seller_restaurant(user, db)
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.restaurant_id != rest.id:
        raise HTTPException(404, "Order not found")
    if order.status not in allowed_from:
        raise HTTPException(409, f"Cannot move order from {order.status.value} to {target.value}")
    order.status = target
    order.updated_at = datetime.utcnow()

    extra: dict[str, Any] = {}
    if target == OrderStatus.ready:
        candidates = find_best_riders(db, rest, limit=3)
        extra["candidate_riders"] = [str(r.id) for _, r in candidates]
        for _, r in candidates:
            push_notification(db, r.user_id, "New Delivery Request", f"Pickup at {rest.name} ({rest.locality}) • ₹{max(45, int(order.distance_km * 18 + 25))}")
            await manager.broadcast(f"rider:{r.id}", {
                "type": "new_delivery_request",
                "order_id": str(order.id),
                "order_number": order.order_number,
                "restaurant_name": rest.name,
            })

    cust = db.get(Customer, order.customer_id)
    if cust:
        push_notification(db, cust.user_id, f"Order {order.order_number} Update", f"Status is now {target.value.upper()}.")
    log_activity(db, event_name, "order", order.id, f"{order.order_number} -> {target.value}", user)
    db.commit()
    db.refresh(order)
    await broadcast_order_update(order, db, event_name, extra)
    return serialize_order(order, db, viewer_role="seller")


@router.post("/api/v1/seller/orders/{order_id}/accept")
async def seller_accept_order(order_id: str, user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    return await _seller_transition_order(order_id, user, db, {OrderStatus.placed, OrderStatus.pending}, OrderStatus.accepted, "order_accepted")


@router.post("/api/v1/seller/orders/{order_id}/preparing")
async def seller_preparing_order(order_id: str, user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    return await _seller_transition_order(order_id, user, db, {OrderStatus.placed, OrderStatus.accepted}, OrderStatus.preparing, "order_preparing")


@router.post("/api/v1/seller/orders/{order_id}/ready")
async def seller_ready_order(order_id: str, user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    return await _seller_transition_order(order_id, user, db, {OrderStatus.accepted, OrderStatus.preparing}, OrderStatus.ready, "order_ready")


@router.post("/api/v1/seller/orders/{order_id}/reject")
async def seller_reject_order(order_id: str, user: User = Depends(require_roles(UserRole.seller)), db: Session = Depends(get_db)):
    return await _seller_transition_order(order_id, user, db, {OrderStatus.placed, OrderStatus.pending}, OrderStatus.cancelled, "order_rejected")


# ==================== RIDER APIS ====================
@router.get("/api/v1/rider/dashboard")
def rider_dashboard(user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    rider = user.rider
    if not rider:
        raise HTTPException(404, "Rider profile missing")
    active = (
        db.query(Order)
        .filter(
            Order.rider_id == rider.id,
            Order.status.in_([OrderStatus.assigned, OrderStatus.picked_up, OrderStatus.out_for_delivery, OrderStatus.arrived]),
        )
        .order_by(desc(Order.updated_at))
        .first()
    )
    ready_orders = db.query(Order).filter(Order.status == OrderStatus.ready, Order.rider_id.is_(None)).order_by(desc(Order.created_at)).all()
    requests = []
    for o in ready_orders:
        rest = db.get(Restaurant, o.restaurant_id) if o.restaurant_id else None
        pickup_km = haversine_km(rider.last_latitude or 17.4319, rider.last_longitude or 78.4092, rest.latitude if rest else 17.4319, rest.longitude if rest else 78.4092)
        d = serialize_order(o, db, viewer_role="rider")
        d["pickup_km"] = round(pickup_km, 2)
        d["estimated_payout"] = max(45, int(round((pickup_km + o.distance_km) * 16 + 22)))
        requests.append(d)
    requests.sort(key=lambda x: x["pickup_km"])

    return {
        "rider": serialize_user(user, db),
        "active_order": serialize_order(active, db, viewer_role="rider") if active else None,
        "requests": requests,
        "location": {"lat": rider.last_latitude, "lng": rider.last_longitude} if rider.last_latitude is not None else None,
    }


@router.post("/api/v1/rider/availability")
async def rider_toggle_availability(
    payload: RiderAvailabilityRequest,
    user: User = Depends(require_roles(UserRole.rider, UserRole.driver)),
    db: Session = Depends(get_db),
):
    rider = user.rider
    rider.is_online = payload.is_online
    if payload.lat is not None and payload.lng is not None:
        rider.last_latitude = payload.lat
        rider.last_longitude = payload.lng
    rider.last_ping_at = datetime.utcnow()
    log_activity(db, "rider_availability", "rider", rider.id, f"online={rider.is_online}", user)
    db.commit()
    await manager.broadcast("admin:live", {"type": "rider_availability", "rider_id": str(rider.id), "is_online": rider.is_online})
    return {"is_online": rider.is_online}


@router.post("/api/v1/rider/location")
async def rider_update_location(
    payload: LocationUpdateRequest,
    user: User = Depends(require_roles(UserRole.rider, UserRole.driver)),
    db: Session = Depends(get_db),
):
    rider = user.rider
    rider.last_latitude = payload.lat
    rider.last_longitude = payload.lng
    rider.last_ping_at = datetime.utcnow()

    active_orders = db.query(Order).filter(
        Order.rider_id == rider.id,
        Order.status.in_([OrderStatus.assigned, OrderStatus.picked_up, OrderStatus.out_for_delivery, OrderStatus.arrived]),
    ).all()

    active_id = active_orders[0].id if active_orders else None
    db.add(RiderLocation(
        rider_id=rider.id,
        order_id=active_id,
        latitude=payload.lat,
        longitude=payload.lng,
        heading=payload.heading,
    ))

    results = []
    for order in active_orders:
        dist = round(haversine_km(payload.lat, payload.lng, order.delivery_latitude, order.delivery_longitude), 2)
        eta = estimate_eta_minutes(dist, 0 if order.status in (OrderStatus.picked_up, OrderStatus.out_for_delivery, OrderStatus.arrived) else 6)
        order.distance_km = dist
        order.estimated_minutes = eta
        results.append({"order_id": str(order.id), "distance_km": dist, "eta_minutes": eta})
        await broadcast_order_update(order, db, "rider_location", {
            "rider_id": str(rider.id),
            "rider_location": {"lat": payload.lat, "lng": payload.lng},
            "distance_km": dist,
            "eta_minutes": eta,
        })

    db.commit()
    await manager.broadcast("admin:live", {
        "type": "rider_gps",
        "rider_id": str(rider.id),
        "lat": payload.lat,
        "lng": payload.lng,
    })
    return {"recorded": True, "lat": payload.lat, "lng": payload.lng, "active_orders": results}


@router.get("/api/v1/rider/requests")
def rider_list_requests(user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    return rider_dashboard(user, db)["requests"]


@router.post("/api/v1/rider/orders/{order_id}/accept")
async def rider_accept_order(order_id: str, user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    rider = user.rider
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order:
        raise HTTPException(404, "Order not found")
    if order.status != OrderStatus.ready:
        raise HTTPException(409, "Order is not ready for rider assignment.")
    if order.rider_id is not None and order.rider_id != rider.id:
        raise HTTPException(409, "Order is already assigned to another rider.")
    order.rider_id = rider.id
    order.status = OrderStatus.assigned
    order.updated_at = datetime.utcnow()
    cust = db.get(Customer, order.customer_id)
    if cust:
        push_notification(db, cust.user_id, "Rider Assigned", f"{user.full_name} is heading to the restaurant.")
    log_activity(db, "rider_accepted", "order", order.id, f"{user.full_name} accepted {order.order_number}", user)
    db.commit()
    db.refresh(order)
    await broadcast_order_update(order, db, "rider_assigned", {"rider_name": user.full_name, "rider_id": str(rider.id)})
    return serialize_order(order, db, viewer_role="rider")


@router.post("/api/v1/rider/orders/{order_id}/reject")
def rider_reject_order(order_id: str, user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    log_activity(db, "rider_rejected", "order", order_id, f"{user.full_name} declined order", user)
    db.commit()
    return {"declined": True}


@router.post("/api/v1/rider/orders/{order_id}/pickup")
async def rider_pickup_order(order_id: str, user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    rider = user.rider
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.rider_id != rider.id:
        raise HTTPException(404, "Assigned order not found")
    if order.status not in (OrderStatus.assigned, OrderStatus.ready):
        raise HTTPException(409, f"Cannot pick up order in {order.status.value} state.")
    order.status = OrderStatus.picked_up
    order.updated_at = datetime.utcnow()
    log_activity(db, "order_picked_up", "order", order.id, f"{order.order_number} picked up by {user.full_name}", user)
    db.commit()
    db.refresh(order)
    await broadcast_order_update(order, db, "order_picked_up")
    return serialize_order(order, db, viewer_role="rider")


@router.post("/api/v1/rider/orders/{order_id}/arrived")
async def rider_arrived_order(order_id: str, user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    rider = user.rider
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.rider_id != rider.id:
        raise HTTPException(404, "Assigned order not found")
    if order.status not in (OrderStatus.picked_up, OrderStatus.out_for_delivery):
        raise HTTPException(409, "Order must be picked up first.")
    order.status = OrderStatus.arrived
    order.updated_at = datetime.utcnow()
    log_activity(db, "rider_arrived", "order", order.id, f"{user.full_name} arrived for {order.order_number}", user)
    db.commit()
    db.refresh(order)
    await broadcast_order_update(order, db, "rider_arrived")
    return serialize_order(order, db, viewer_role="rider")


@router.post("/api/v1/rider/orders/{order_id}/verify-pin")
async def rider_verify_pin(
    order_id: str,
    payload: PinVerifyRequest,
    user: User = Depends(require_roles(UserRole.rider, UserRole.driver)),
    db: Session = Depends(get_db),
):
    rider = user.rider
    oid = parse_uuid(order_id, "order_id")
    order = db.get(Order, oid)
    if not order or order.rider_id != rider.id:
        raise HTTPException(404, "Assigned order not found")
    if order.status not in (OrderStatus.picked_up, OrderStatus.out_for_delivery, OrderStatus.arrived):
        raise HTTPException(409, "Order must be picked up before delivery verification.")

    ver = db.query(DeliveryVerification).filter(DeliveryVerification.order_id == order.id).first()
    if not ver:
        raise HTTPException(500, "Delivery PIN record missing.")
    if ver.verified_at is not None:
        raise HTTPException(409, "Delivery PIN already verified.")
    if ver.expires_at < datetime.utcnow():
        raise HTTPException(410, "Delivery PIN has expired.")
    if ver.attempts >= ver.max_attempts:
        raise HTTPException(429, "Maximum PIN verification attempts exceeded. Contact admin.")

    if not verify_secret_code(payload.pin, ver.pin_hash):
        ver.attempts += 1
        db.commit()
        remaining = max(0, ver.max_attempts - ver.attempts)
        raise HTTPException(400, f"Incorrect delivery PIN. {remaining} attempts remaining.")

    ver.verified_at = datetime.utcnow()
    ver.verified_by_rider_id = rider.id
    order.status = OrderStatus.delivered
    order.updated_at = datetime.utcnow()

    # Mark COD payment complete on successful verified handoff
    if order.payment_method == "cod":
        order.payment_status = "paid"
        if order.payment:
            order.payment.status = "paid"
            order.payment.paid_at = datetime.utcnow()

    payout = max(45.0, round(order.distance_km * 18.0 + 28.0, 2))
    rider.total_deliveries += 1
    rider.total_earnings += payout

    cust = db.get(Customer, order.customer_id)
    if cust:
        push_notification(db, cust.user_id, f"Order {order.order_number} Delivered!", "Delivery PIN verified successfully. Enjoy your meal!")
    log_activity(db, "delivery_verified", "order", order.id, f"{order.order_number} delivered & PIN verified by {user.full_name}", user)
    db.commit()
    db.refresh(order)

    await broadcast_order_update(order, db, "delivery_verified", {"payout": payout})
    return {"verified": True, "payout": payout, "order": serialize_order(order, db, viewer_role="rider")}


@router.get("/api/v1/rider/history")
def rider_history(user: User = Depends(require_roles(UserRole.rider, UserRole.driver)), db: Session = Depends(get_db)):
    rider = user.rider
    rows = db.query(Order).filter(Order.rider_id == rider.id, Order.status == OrderStatus.delivered).order_by(desc(Order.updated_at)).all()
    items = []
    for o in rows:
        d = serialize_order(o, db, viewer_role="rider")
        d["payout"] = max(45.0, round(o.distance_km * 18.0 + 28.0, 2))
        items.append(d)
    return {"total_deliveries": rider.total_deliveries, "total_earnings": round(rider.total_earnings, 2), "deliveries": items}


# ==================== AI VOICE ASSISTANT (EN / HI / TE) ====================
@router.post("/api/v1/ai/voice")
def ai_voice_assistant(
    payload: VoiceQueryRequest,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    text = payload.text.strip()
    lower = text.lower()
    lang = payload.language if payload.language in ("en", "hi", "te") else "en"

    status_keywords = ["where", "status", "track", "eta", "late", "delay", "kahan", "kab", "ekkada", "epudu", "స్థితి", "ఎక్కడ", "कहाँ", "कब"]
    cart_keywords = ["cart", "checkout", "basket", "కార్ట్", "कार्ट"]
    recommend_keywords = ["recommend", "best", "suggest", "popular", "near", "మంచి", "సిఫార్సు", "बेस्ट", "सुझाव"]

    if any(k in lower for k in status_keywords):
        order = None
        if payload.order_id:
            try:
                order = db.get(Order, parse_uuid(payload.order_id))
            except HTTPException:
                order = None
        if not order and user and user.role == UserRole.customer and user.customer:
            order = db.query(Order).filter(Order.customer_id == user.customer.id).order_by(desc(Order.created_at)).first()
        if order:
            msg_map = {
                "en": f"Your order {order.order_number} is currently {order.status.value.replace('_', ' ')}. Estimated arrival in {order.estimated_minutes} minutes.",
                "hi": f"आपका ऑर्डर {order.order_number} अभी {order.status.value.replace('_', ' ')} स्थिति में है। अनुमानित समय {order.estimated_minutes} मिनट है।",
                "te": f"మీ ఆర్డర్ {order.order_number} ప్రస్తుతం {order.status.value.replace('_', ' ')} స్థితిలో ఉంది. సుమారు {order.estimated_minutes} నిమిషాల్లో చేరుకుంటుంది.",
            }
            return {"intent": "order_status", "action": "track", "language": lang, "reply_text": msg_map[lang], "order": serialize_order(order, db, "customer" if user else "public")}
        none_map = {
            "en": "You do not have an active order right now. Tell me what food you would like to search for!",
            "hi": "अभी आपका कोई सक्रिय ऑर्डर नहीं है। बताएं आप क्या खाना पसंद करेंगे?",
            "te": "ప్రస్తుతం మీకు యాక్టివ్ ఆర్డర్ లేదు. మీరు ఏ ఫుడ్ వెతకాలనుకుంటున్నారో చెప్పండి!",
        }
        return {"intent": "order_status", "action": None, "language": lang, "reply_text": none_map[lang]}

    if any(k in lower for k in cart_keywords):
        reply = {
            "en": "Opening your cart now.",
            "hi": "आपका कार्ट खोला जा रहा है।",
            "te": "మీ కార్ట్ తెరవబడుతోంది.",
        }[lang]
        return {"intent": "open_cart", "action": "cart", "language": lang, "reply_text": reply}

    if any(k in lower for k in recommend_keywords):
        recs = ai_recommendations(lat=payload.lat or 17.4319, lng=payload.lng or 78.4092, user=user, db=db)
        top_names = ", ".join(r["name"] for r in recs[:3])
        reply = {
            "en": f"Top recommendations near you right now are {top_names}.",
            "hi": f"आपके पास के सबसे बेहतरीन रेस्टोरेंट हैं: {top_names}.",
            "te": f"మీ దగ్గర ఉన్న అత్యుత్తమ రెస్టారెంట్లు: {top_names}.",
        }[lang]
        return {"intent": "recommend", "action": "home", "language": lang, "reply_text": reply, "restaurants": recs[:3]}

    # Search dishes & restaurants
    clean_q = re.sub(r"\b(search|find|order|show|me|for|please|mujhe|chahiye|kavali|want|buy)\b", "", lower).strip() or lower
    hits = search_all(q=clean_q, lat=payload.lat, lng=payload.lng, db=db)
    if hits["products"]:
        p = hits["products"][0]
        reply = {
            "en": f"I found {len(hits['products'])} dishes for {clean_q}. Top match is {p['name']} from {p['restaurant_name']} at ₹{int(p['price'])}.",
            "hi": f"{clean_q} के लिए {len(hits['products'])} डिश मिली हैं। सबसे बढ़िया है {p['restaurant_name']} से {p['name']}, कीमत ₹{int(p['price'])}.",
            "te": f"{clean_q} కోసం {len(hits['products'])} వంటకాలు దొరికాయి. ఉత్తమ ఎంపిక {p['restaurant_name']} నుండి {p['name']}, ధర ₹{int(p['price'])}.",
        }[lang]
    elif hits["restaurants"]:
        r = hits["restaurants"][0]
        reply = {
            "en": f"I found {len(hits['restaurants'])} restaurants matching {clean_q}, including {r['name']} delivering in {r['delivery_time']}.",
            "hi": f"{clean_q} के लिए {len(hits['restaurants'])} रेस्टोरेंट मिले, जैसे {r['name']} ({r['delivery_time']}).",
            "te": f"{clean_q} కోసం {len(hits['restaurants'])} రెస్టారెంట్లు దొరికాయి, {r['name']} ({r['delivery_time']}).",
        }[lang]
    else:
        reply = {
            "en": f"I couldn't find exact matches for {clean_q}. Try saying Biryani, Pizza, Burger, Momos, Cake, or Order status.",
            "hi": f"{clean_q} के लिए कोई परिणाम नहीं मिला। बिरयानी, पिज़्ज़ा, बर्गर या ऑर्डर स्टेटस बोलें।",
            "te": f"{clean_q} కోసం ఫలితాలు దొరకలేదు. బిర్యానీ, పిజ్జా, బర్గర్ లేదా ఆర్డర్ స్టేటస్ అని ప్రయత్నించండి.",
        }[lang]
    return {"intent": "search", "action": "search", "query": clean_q, "language": lang, "reply_text": reply, **hits}


# ==================== ADMIN APIS ====================
@router.get("/api/v1/admin/overview")
def admin_overview(user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    customers = db.query(Customer).count()
    riders = db.query(Rider).count()
    sellers = db.query(Seller).count()
    orders = db.query(Order).all()
    active_orders = sum(1 for o in orders if o.status in ACTIVE_ORDER_STATUSES)
    delivered_orders = sum(1 for o in orders if o.status == OrderStatus.delivered)
    revenue = sum(o.total_amount for o in orders if o.status != OrderStatus.cancelled)
    pending_riders = db.query(Rider).filter(Rider.is_verified.is_(False)).count()
    pending_sellers = db.query(Seller).filter(Seller.is_verified.is_(False)).count()
    open_complaints = db.query(Complaint).filter(Complaint.status == "open").count()
    return {
        "customers": customers,
        "riders": riders,
        "sellers": sellers,
        "total_orders": len(orders),
        "active_orders": active_orders,
        "delivered_orders": delivered_orders,
        "gross_revenue": round(revenue, 2),
        "commission_estimate": round(revenue * 0.18, 2),
        "pending_verifications": pending_riders + pending_sellers,
        "open_complaints": open_complaints,
    }


@router.get("/api/v1/admin/users")
def admin_users(role: str | None = None, user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    q = db.query(User).order_by(desc(User.created_at))
    if role in ("customer", "rider", "seller", "admin"):
        q = q.filter(User.role == UserRole(role))
    return [serialize_user(u, db) for u in q.all()]


@router.post("/api/v1/admin/users/{user_id}/status")
def admin_toggle_user_status(
    user_id: str,
    payload: UserStatusRequest,
    user: User = Depends(require_roles(UserRole.admin)),
    db: Session = Depends(get_db),
):
    uid = parse_uuid(user_id, "user_id")
    target = db.get(User, uid)
    if not target:
        raise HTTPException(404, "User not found")
    target.is_suspended = payload.is_suspended
    log_activity(db, "user_suspended" if payload.is_suspended else "user_activated", "user", target.id, target.email, user)
    db.commit()
    return serialize_user(target, db)


@router.post("/api/v1/admin/riders/{rider_id}/verify")
def admin_verify_rider(rider_id: str, payload: VerifyAccountRequest, user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    rid = parse_uuid(rider_id, "rider_id")
    rider = db.get(Rider, rid)
    if not rider:
        raise HTTPException(404, "Rider not found")
    rider.is_verified = payload.is_verified
    push_notification(db, rider.user_id, "Account Verification", "Your rider account is verified!" if payload.is_verified else "Verification revoked by admin.")
    log_activity(db, "rider_verified" if payload.is_verified else "rider_unverified", "rider", rider.id, str(rider.id), user)
    db.commit()
    return {"rider_id": str(rider.id), "is_verified": rider.is_verified}


@router.post("/api/v1/admin/sellers/{seller_id}/verify")
def admin_verify_seller(seller_id: str, payload: VerifyAccountRequest, user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    sid = parse_uuid(seller_id, "seller_id")
    seller = db.get(Seller, sid)
    if not seller:
        raise HTTPException(404, "Seller not found")
    seller.is_verified = payload.is_verified
    db.query(Restaurant).filter(Restaurant.seller_id == seller.id).update({"is_verified": payload.is_verified})
    push_notification(db, seller.user_id, "Outlet Verification", "Your restaurant is verified!" if payload.is_verified else "Verification revoked by admin.")
    log_activity(db, "seller_verified" if payload.is_verified else "seller_unverified", "seller", seller.id, str(seller.id), user)
    db.commit()
    return {"seller_id": str(seller.id), "is_verified": seller.is_verified}


@router.get("/api/v1/admin/orders")
def admin_orders(user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    rows = db.query(Order).order_by(desc(Order.created_at)).limit(100).all()
    return [serialize_order(o, db, viewer_role="admin") for o in rows]


@router.get("/api/v1/admin/live")
def admin_live(user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    active_orders = db.query(Order).filter(Order.status.in_(ACTIVE_ORDER_STATUSES)).order_by(desc(Order.updated_at)).all()
    riders = db.query(Rider).filter(Rider.is_online.is_(True)).all()
    return {
        "active_orders": [serialize_order(o, db, viewer_role="admin") for o in active_orders],
        "riders": [
            {
                "id": str(r.id),
                "name": db.get(User, r.user_id).full_name if db.get(User, r.user_id) else "Rider",
                "vehicle_reg_number": r.vehicle_reg_number,
                "is_verified": r.is_verified,
                "lat": r.last_latitude,
                "lng": r.last_longitude,
                "last_ping_at": r.last_ping_at.isoformat() if r.last_ping_at else None,
            }
            for r in riders
            if r.last_latitude is not None
        ],
    }


@router.get("/api/v1/admin/complaints")
def admin_complaints(user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    rows = db.query(Complaint).order_by(desc(Complaint.created_at)).all()
    return [
        {
            "id": str(c.id),
            "user_id": str(c.user_id),
            "user_name": db.get(User, c.user_id).full_name if db.get(User, c.user_id) else "User",
            "order_id": str(c.order_id) if c.order_id else None,
            "subject": c.subject,
            "message": c.message,
            "status": c.status,
            "resolution": c.resolution,
            "created_at": c.created_at.isoformat(),
        }
        for c in rows
    ]


@router.post("/api/v1/admin/complaints/{complaint_id}/resolve")
def admin_resolve_complaint(
    complaint_id: str,
    payload: ResolveComplaintRequest,
    user: User = Depends(require_roles(UserRole.admin)),
    db: Session = Depends(get_db),
):
    cid = parse_uuid(complaint_id, "complaint_id")
    comp = db.get(Complaint, cid)
    if not comp:
        raise HTTPException(404, "Complaint not found")
    comp.status = "resolved"
    comp.resolution = payload.resolution
    comp.resolved_at = datetime.utcnow()
    log_activity(db, "complaint_resolved", "complaint", comp.id, payload.resolution, user)
    db.commit()
    return {"id": str(comp.id), "status": comp.status, "resolution": comp.resolution}


@router.get("/api/v1/admin/activity")
def admin_activity(user: User = Depends(require_roles(UserRole.admin)), db: Session = Depends(get_db)):
    rows = db.query(ActivityLog).order_by(desc(ActivityLog.created_at)).limit(80).all()
    return [
        {
            "id": str(a.id),
            "role": a.role,
            "action": a.action,
            "entity_type": a.entity_type,
            "entity_id": a.entity_id,
            "details": a.details,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


# ==================== WEBSOCKETS ====================
async def _ws_loop(channel: str, websocket: WebSocket):
    await manager.connect(channel, websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        manager.disconnect(channel, websocket)
    except Exception:
        manager.disconnect(channel, websocket)


@router.websocket("/ws/orders/{order_id}")
async def ws_order(order_id: str, websocket: WebSocket):
    await _ws_loop(f"order:{order_id}", websocket)


@router.websocket("/ws/seller/{restaurant_id}")
async def ws_seller(restaurant_id: str, websocket: WebSocket):
    await _ws_loop(f"seller:{restaurant_id}", websocket)


@router.websocket("/ws/rider/{rider_id}")
async def ws_rider(rider_id: str, websocket: WebSocket):
    await _ws_loop(f"rider:{rider_id}", websocket)


@router.websocket("/ws/admin")
async def ws_admin(websocket: WebSocket):
    await _ws_loop("admin:live", websocket)
