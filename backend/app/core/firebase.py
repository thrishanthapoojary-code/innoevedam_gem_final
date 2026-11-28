import firebase_admin
from firebase_admin import credentials, firestore
from app.core.config import get_settings


def initialize_firebase() -> firebase_admin.App | None:
    if firebase_admin._apps:
        return firebase_admin.get_app()

    settings = get_settings()
    if not (
        settings.firebase_project_id
        and settings.firebase_client_email
        and settings.firebase_private_key
    ):
        return None

    cred = credentials.Certificate(
        {
            "type": "service_account",
            "project_id": settings.firebase_project_id,
            "client_email": settings.firebase_client_email,
            "private_key": settings.firebase_private_key.replace("\\n", "\n"),
            "token_uri": "https://oauth2.googleapis.com/token",
        }
    )
    return firebase_admin.initialize_app(cred)


def get_firestore_client():
    app = initialize_firebase()
    if app is None:
        return None
    return firestore.client(app=app)
