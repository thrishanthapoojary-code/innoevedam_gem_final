import os
from datetime import datetime, timezone
from dotenv import load_dotenv

load_dotenv()

FIREBASE_SERVICE_ACCOUNT_JSON = (
    os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
    or os.getenv("FIREBASE_CREDENTIALS_JSON", "").strip()
)
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
FRONTEND_URL = os.getenv("FRONTEND_URL", "").strip()
CACHE_TTL_SECONDS = 30

_raw_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
if FRONTEND_URL:
    _raw_origins.append(FRONTEND_URL.rstrip("/"))

for extra in os.getenv("ALLOWED_ORIGINS", "").split(","):
    cleaned = extra.strip().rstrip("/")
    if cleaned:
        _raw_origins.append(cleaned)

ALLOWED_ORIGINS = list(dict.fromkeys(_raw_origins))


def utc_now() -> datetime:
    return datetime.now(timezone.utc)
