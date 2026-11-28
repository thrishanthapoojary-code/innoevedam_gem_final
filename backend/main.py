from typing import Any
from firebase_admin import firestore
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from config import ALLOWED_ORIGINS, utc_now
from firebase_client import db, get_current_user, require_roles, verify_admin
from gemini_service import (
    analyze_decision_ripples,
    get_gemini_client,
    get_gemini_key_status,
    mask_api_key,
    test_live_gemini_key,
)
from models import (
    AnalyzeDecisionRequest,
    CreateDecisionRequest,
    StatusTransitionRequest,
    UpdateApiKeyRequest,
    UpdateTeamDependenciesRequest,
    UpdateUserRequest,
)
from ripple_service import (
    acknowledge_ripple_node,
    complete_ripple_node,
    create_decision_with_nodes,
    get_decision_for_user,
    list_audit_logs,
    list_decisions_for_user,
    list_my_ripples,
    list_teams,
    seed_hackathon_data,
    transition_decision_status,
    update_team_dependencies,
)

app = FastAPI(title="The Ripple Effect API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "the-ripple-effect-api",
        "timestamp": utc_now().isoformat(),
    }


@app.get("/teams")
def get_teams(_: dict[str, Any] = Depends(get_current_user)) -> list[dict[str, Any]]:
    return list_teams()


@app.patch("/teams/{team_id}")
def patch_team_dependencies(
    team_id: str,
    req: UpdateTeamDependenciesRequest,
    user: dict[str, Any] = Depends(require_roles("admin", "manager")),
) -> dict[str, Any]:
    return update_team_dependencies(team_id, req.dependencies, user)


@app.post("/decisions/analyze")
def analyze_decision(
    req: AnalyzeDecisionRequest,
    _: dict[str, Any] = Depends(require_roles("admin", "manager")),
) -> dict[str, Any]:
    teams = list_teams()
    nodes = analyze_decision_ripples(req, teams)
    return {"nodes": [node.model_dump() for node in nodes]}


@app.post("/decisions", status_code=status.HTTP_201_CREATED)
def create_decision(
    req: CreateDecisionRequest,
    user: dict[str, Any] = Depends(require_roles("admin", "manager")),
) -> dict[str, Any]:
    return create_decision_with_nodes(user, req)


@app.get("/decisions")
def list_decisions(
    user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    return list_decisions_for_user(user)


@app.get("/decisions/{decision_id}")
def get_decision(
    decision_id: str,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return get_decision_for_user(decision_id, user)


@app.post("/decisions/{decision_id}/status")
def update_decision_status(
    decision_id: str,
    req: StatusTransitionRequest,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return transition_decision_status(decision_id, req.status, user)


@app.patch("/ripples/{node_id}/acknowledge")
def acknowledge_ripple(
    node_id: str,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return acknowledge_ripple_node(node_id, user)


@app.patch("/ripples/{node_id}/complete")
def complete_ripple(
    node_id: str,
    user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    return complete_ripple_node(node_id, user)


@app.get("/my-ripples")
def get_my_ripples(
    user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    return list_my_ripples(user)


@app.get("/admin/audit-logs")
def get_audit_logs(
    _: dict[str, Any] = Depends(require_roles("admin", "manager")),
) -> list[dict[str, Any]]:
    return list_audit_logs()


@app.post("/admin/keys")
def update_api_key(
    req: UpdateApiKeyRequest,
    admin: dict[str, Any] = Depends(verify_admin),
) -> dict[str, str]:
    cleaned_key = req.gemini_api_key.strip()
    if len(cleaned_key) < 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid gemini_api_key: must be at least 10 characters.",
        )

    db.collection("config").document("api_keys").set(
        {
            "gemini_api_key": cleaned_key,
            "updated_at": firestore.SERVER_TIMESTAMP,
            "updated_by": admin["uid"],
        },
        merge=True,
    )

    get_gemini_client(force_refresh=True)

    return {
        "status": "updated",
        "key_preview": mask_api_key(cleaned_key),
    }


@app.get("/admin/keys/status")
def get_api_key_status(
    _: dict[str, Any] = Depends(verify_admin),
) -> dict[str, Any]:
    return get_gemini_key_status()


@app.post("/admin/keys/test")
def test_api_key_endpoint(
    _: dict[str, Any] = Depends(verify_admin),
) -> dict[str, Any]:
    return test_live_gemini_key()


@app.post("/admin/seed")
def seed_data(
    admin: dict[str, Any] = Depends(verify_admin),
) -> dict[str, Any]:
    return seed_hackathon_data(admin)


@app.get("/admin/users")
def list_users(
    _: dict[str, Any] = Depends(verify_admin),
) -> list[dict[str, Any]]:
    docs = db.collection("users").stream()
    return [doc.to_dict() | {"uid": doc.id} for doc in docs]


@app.patch("/admin/users/{uid}")
def update_user(
    uid: str,
    req: UpdateUserRequest,
    _: dict[str, Any] = Depends(verify_admin),
) -> dict[str, Any]:
    user_ref = db.collection("users").document(uid)
    user_snap = user_ref.get()
    if not user_snap.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    updates: dict[str, Any] = {}
    if req.role is not None:
        updates["role"] = req.role
    if req.teamId is not None:
        updates["teamId"] = req.teamId

    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No update fields provided",
        )

    updates["updatedAt"] = utc_now()
    user_ref.update(updates)
    existing = user_snap.to_dict() or {}
    return {**existing, **updates, "uid": uid}
