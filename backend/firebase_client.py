from __future__ import annotations
import json
import os
from pathlib import Path
from typing import Any, Callable, Optional
import firebase_admin
from firebase_admin import auth, credentials, firestore
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from config import FIREBASE_SERVICE_ACCOUNT_JSON

_BASE_DIR = Path(__file__).resolve().parent
_FALLBACK_KEY_FILE = _BASE_DIR / "serviceAccountKey.json"


def _resolve_credentials() -> credentials.Base | None:
    if FIREBASE_SERVICE_ACCOUNT_JSON:
        if FIREBASE_SERVICE_ACCOUNT_JSON.startswith("{"):
            return credentials.Certificate(json.loads(FIREBASE_SERVICE_ACCOUNT_JSON))
        candidate = Path(FIREBASE_SERVICE_ACCOUNT_JSON)
        if candidate.is_file():
            return credentials.Certificate(str(candidate))
        raise RuntimeError("Invalid FIREBASE_SERVICE_ACCOUNT_JSON value")

    if _FALLBACK_KEY_FILE.is_file():
        return credentials.Certificate(str(_FALLBACK_KEY_FILE))

    if os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "").strip():
        return credentials.ApplicationDefault()

    return None


def get_firebase_app() -> firebase_admin.App:
    if firebase_admin._apps:
        return firebase_admin.get_app()

    cred = _resolve_credentials()
    if cred is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Firebase Admin SDK is not initialized on backend. "
                "Set FIREBASE_SERVICE_ACCOUNT_JSON or place serviceAccountKey.json in backend/."
            ),
        )
    return firebase_admin.initialize_app(cred)


class _FirestoreProxy:
    def _client(self):
        app = get_firebase_app()
        return firestore.client(app=app)

    def collection(self, *args: Any, **kwargs: Any):
        return self._client().collection(*args, **kwargs)

    def batch(self):
        return self._client().batch()


try:
    if _resolve_credentials() is not None and not firebase_admin._apps:
        firebase_admin.initialize_app(_resolve_credentials())
except Exception:
    pass

db = _FirestoreProxy()

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> dict[str, Any]:
    if creds is None or not creds.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token",
        )

    app = get_firebase_app()
    try:
        decoded = auth.verify_id_token(creds.credentials, app=app)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired Firebase ID token: {exc}",
        ) from exc

    uid = decoded.get("uid")
    if not uid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed Firebase token payload",
        )

    user_snap = db.collection("users").document(uid).get()
    if not user_snap.exists:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Firestore users/{uid} profile not found",
        )

    user_data = user_snap.to_dict() or {}
    return {
        "uid": uid,
        "email": user_data.get("email") or decoded.get("email", ""),
        "role": user_data.get("role", ""),
        "teamId": user_data.get("teamId", ""),
    }


def verify_admin(
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> dict[str, Any]:
    user = get_current_user(creds)
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin role required (users/{uid}.role must equal 'admin')",
        )
    return user


def require_roles(*allowed_roles: str) -> Callable[[dict[str, Any]], dict[str, Any]]:
    def _role_guard(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user.get("role") not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions",
            )
        return user

    return _role_guard
