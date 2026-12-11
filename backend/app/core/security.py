import json
import os
import threading
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Deque, Dict, Optional

import firebase_admin
from fastapi import Depends, Header
from firebase_admin import auth as fb_auth
from firebase_admin import credentials, firestore
from google.auth.credentials import AnonymousCredentials
from google.cloud import firestore as gcloud_firestore

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.logging import logger, user_id_ctx


@dataclass(frozen=True)
class TokenClaims:
    uid: str
    email: str
    name: str


@dataclass(frozen=True)
class CurrentUser:
    uid: str
    email: str
    display_name: str
    role: str
    is_active: bool


def init_firebase_app() -> firebase_admin.App:
    settings = get_settings()
    if settings.firebase_auth_emulator_host:
        os.environ.setdefault("FIREBASE_AUTH_EMULATOR_HOST", settings.firebase_auth_emulator_host)
    if settings.firestore_emulator_host:
        os.environ.setdefault("FIRESTORE_EMULATOR_HOST", settings.firestore_emulator_host)
    os.environ.setdefault("GCLOUD_PROJECT", settings.firebase_project_id)

    try:
        return firebase_admin.get_app()
    except ValueError:
        pass

    options = {"projectId": settings.firebase_project_id}
    if settings.firebase_service_account_json:
        info = json.loads(settings.firebase_service_account_json)
        cred = credentials.Certificate(info)
        return firebase_admin.initialize_app(cred, options=options)

    creds_path = settings.google_application_credentials or os.environ.get(
        "GOOGLE_APPLICATION_CREDENTIALS"
    )
    if creds_path:
        resolved = creds_path
        if not os.path.isabs(resolved):
            from app.core.config import BACKEND_ROOT

            resolved = str(BACKEND_ROOT / resolved)
        os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = resolved
        cred = credentials.Certificate(resolved)
        return firebase_admin.initialize_app(cred, options=options)

    # Works cleanly with Firebase Auth & Firestore Emulators (no service account file needed).
    return firebase_admin.initialize_app(options=options)


_firestore_client: Optional[gcloud_firestore.Client] = None


def get_firestore_client() -> gcloud_firestore.Client:
    global _firestore_client
    init_firebase_app()
    if _firestore_client is not None:
        return _firestore_client
    settings = get_settings()
    if (
        os.environ.get("FIRESTORE_EMULATOR_HOST")
        and not settings.firebase_service_account_json
        and not settings.google_application_credentials
        and not os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    ):
        _firestore_client = gcloud_firestore.Client(
            project=settings.firebase_project_id,
            credentials=AnonymousCredentials(),
        )
        return _firestore_client
    _firestore_client = firestore.client()
    return _firestore_client


def _extract_bearer_token(authorization: Optional[str]) -> str:
    if not authorization:
        raise AppError("UNAUTHORIZED", "Missing Authorization header.", status_code=401)
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AppError("UNAUTHORIZED", "Invalid Authorization header format.", status_code=401)
    return parts[1].strip()


def verify_firebase_token(
    authorization: Optional[str] = Header(default=None),
) -> TokenClaims:
    init_firebase_app()
    token = _extract_bearer_token(authorization)
    try:
        decoded = fb_auth.verify_id_token(token, check_revoked=True, clock_skew_seconds=60)
    except Exception as exc:
        logger.warning(f"Token verification failed ({type(exc).__name__}): {exc}")
        raise AppError(
            "INVALID_TOKEN",
            "Authentication token is invalid, expired, or revoked.",
            status_code=401,
        )

    uid = decoded.get("uid") or decoded.get("sub")
    if not uid:
        raise AppError("INVALID_TOKEN", "Token does not contain a valid user ID.", status_code=401)
    user_id_ctx.set(uid)
    email = str(decoded.get("email") or "").strip().lower()
    name = str(decoded.get("name") or email.split("@")[0] or "Learner").strip()
    return TokenClaims(uid=uid, email=email, name=name)


def get_current_user(
    claims: TokenClaims = Depends(verify_firebase_token),
) -> CurrentUser:
    db = get_firestore_client()
    doc = db.collection("users").document(claims.uid).get()
    if not doc.exists:
        raise AppError(
            "USER_NOT_BOOTSTRAPPED",
            "User profile is not initialized. Call /api/auth/bootstrap first.",
            status_code=403,
        )
    data = doc.to_dict() or {}
    is_active = bool(data.get("is_active", True))
    if not is_active:
        raise AppError(
            "ACCOUNT_INACTIVE",
            "Your account has been deactivated. Contact an administrator.",
            status_code=403,
        )
    role = str(data.get("role") or "user")
    if role not in ("user", "admin"):
        role = "user"
    return CurrentUser(
        uid=claims.uid,
        email=str(data.get("email") or claims.email),
        display_name=str(data.get("display_name") or claims.name),
        role=role,
        is_active=is_active,
    )


def require_admin(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if user.role != "admin":
        raise AppError(
            "FORBIDDEN",
            "Administrator privileges are required for this action.",
            status_code=403,
        )
    return user


class InMemoryRateLimiter:
    """Simple per-uid sliding-window rate limiter. Resets on backend instance restart."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, key: str, limit: int, window_seconds: int = 60) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= limit:
                raise AppError(
                    "RATE_LIMITED",
                    "Too many requests. Please slow down and try again shortly.",
                    status_code=429,
                    details={"limit": limit, "window_seconds": window_seconds},
                )
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = InMemoryRateLimiter()


def enforce_write_rate_limit(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    settings = get_settings()
    rate_limiter.check(f"write:{user.uid}", settings.rate_limit_write_per_minute, 60)
    return user


def enforce_replay_advance_rate_limit(
    user: CurrentUser = Depends(get_current_user),
) -> CurrentUser:
    settings = get_settings()
    rate_limiter.check(
        f"replay_advance:{user.uid}", settings.rate_limit_replay_advance_per_minute, 60
    )
    return user
