import base64
import hashlib
import hmac
import math
import os
import secrets
import uuid
from datetime import datetime, timedelta
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from database import get_db
from models import User, UserRole

JWT_SECRET = os.getenv("JWT_SECRET", "local-development-secret-change-me")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "600"))
DEMO_OTP_RESPONSE = os.getenv("DEMO_OTP_RESPONSE", "1").lower() in {"1", "true", "yes"}

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(password: str, password_hash: str) -> bool:
    try:
        alg, salt, digest = password_hash.split("$", 2)
        if alg != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 120_000).hex()
        return hmac.compare_digest(candidate, digest)
    except ValueError:
        return False


def hash_secret_code(code: str, salt: str | None = None) -> str:
    s = salt or secrets.token_hex(8)
    digest = hashlib.pbkdf2_hmac("sha256", code.encode(), s.encode(), 60_000).hex()
    return f"{s}${digest}"


def verify_secret_code(code: str, stored_hash: str) -> bool:
    try:
        salt, digest = stored_hash.split("$", 1)
        candidate = hashlib.pbkdf2_hmac("sha256", code.encode(), salt.encode(), 60_000).hex()
        return hmac.compare_digest(candidate, digest)
    except ValueError:
        return False


def _pin_keystream(nonce: bytes, length: int) -> bytes:
    key = hashlib.sha256(f"{JWT_SECRET}:delivery-pin".encode()).digest()
    out = b""
    counter = 0
    while len(out) < length:
        out += hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        counter += 1
    return out[:length]


def protect_pin_for_customer(pin: str) -> str:
    nonce = secrets.token_bytes(12)
    raw = pin.encode()
    ks = _pin_keystream(nonce, len(raw))
    cipher = bytes(a ^ b for a, b in zip(raw, ks))
    return base64.urlsafe_b64encode(nonce + cipher).decode()


def reveal_pin_for_customer(token: str | None) -> str | None:
    if not token:
        return None
    try:
        blob = base64.urlsafe_b64decode(token.encode())
        nonce, cipher = blob[:12], blob[12:]
        ks = _pin_keystream(nonce, len(cipher))
        return bytes(a ^ b for a, b in zip(cipher, ks)).decode()
    except Exception:
        return None


def generate_six_digit_code() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def create_user_token(user: User) -> str:
    payload = {
        "sub": str(user.id),
        "role": user.role.value if isinstance(user.role, UserRole) else str(user.role),
        "scope": "platform",
        "exp": datetime.utcnow() + timedelta(minutes=JWT_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def parse_uuid(value: str, field_name: str = "id") -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid {field_name}") from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = parse_uuid(payload.get("sub"), "token subject")
    except JWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired token") from exc
    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or inactive")
    if user.is_suspended:
        raise HTTPException(status_code=403, detail="Account is suspended. Contact admin.")
    return user


def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User | None:
    if not credentials or not credentials.credentials:
        return None
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = uuid.UUID(str(payload.get("sub")))
        user = db.get(User, user_id)
        if user and user.is_active and not user.is_suspended:
            return user
    except Exception:
        return None
    return None


def require_roles(*allowed_roles: UserRole):
    def guard(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return user
    return guard


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def estimate_eta_minutes(distance_km: float, prep_mins: int = 0) -> int:
    travel_mins = max(3, int(round((distance_km / 24.0) * 60)))
    return max(4, prep_mins + travel_mins)
