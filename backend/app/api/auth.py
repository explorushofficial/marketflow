from fastapi import APIRouter, Body, Depends

from app.core.security import (
    CurrentUser,
    TokenClaims,
    enforce_write_rate_limit,
    get_current_user,
    require_admin,
    verify_firebase_token,
)
from app.models.auth import UserProfile, UserUpdateRequest
from app.repositories.users_repo import (
    bootstrap_user_doc,
    get_user_doc,
    update_user_display_name,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/bootstrap", response_model=UserProfile)
def bootstrap_profile(
    _body: dict | None = Body(default=None),
    claims: TokenClaims = Depends(verify_firebase_token),
) -> UserProfile:
    # Always ignore any client-supplied role or flags; role is strictly server-controlled.
    doc = bootstrap_user_doc(claims.uid, claims.email, claims.name)
    return UserProfile(
        uid=doc["uid"],
        email=doc["email"],
        display_name=doc["display_name"],
        role=doc["role"],
        is_active=bool(doc["is_active"]),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


@router.get("/me", response_model=UserProfile)
def get_me(user: CurrentUser = Depends(get_current_user)) -> UserProfile:
    doc = get_user_doc(user.uid)
    return UserProfile(
        uid=user.uid,
        email=user.email,
        display_name=user.display_name,
        role=user.role,  # type: ignore[arg-type]
        is_active=user.is_active,
        created_at=str(doc.get("created_at", "")) if doc else "",
        updated_at=str(doc.get("updated_at", "")) if doc else "",
    )


@router.patch("/me", response_model=UserProfile)
def update_me(
    payload: UserUpdateRequest,
    user: CurrentUser = Depends(enforce_write_rate_limit),
) -> UserProfile:
    doc = update_user_display_name(user.uid, payload.display_name)
    return UserProfile(
        uid=doc["uid"],
        email=doc["email"],
        display_name=doc["display_name"],
        role=doc["role"],
        is_active=bool(doc["is_active"]),
        created_at=doc["created_at"],
        updated_at=doc["updated_at"],
    )


@router.get("/admin-check")
def admin_check(admin: CurrentUser = Depends(require_admin)) -> dict:
    return {"ok": True, "uid": admin.uid, "role": admin.role}
