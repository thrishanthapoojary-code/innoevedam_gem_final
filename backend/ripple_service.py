from __future__ import annotations
from typing import Any
from fastapi import HTTPException, status
from config import utc_now
from firebase_client import db
from models import CreateDecisionRequest


def list_teams() -> list[dict[str, Any]]:
    docs = db.collection("teams").stream()
    return [doc.to_dict() | {"teamId": doc.id} for doc in docs]


def _serialize_doc(doc_id: str, data: dict[str, Any], id_key: str) -> dict[str, Any]:
    return {**data, id_key: doc_id}


def _record_audit_event(
    action: str,
    actor: dict[str, Any],
    target_id: str,
    summary: str,
) -> None:
    try:
        db.collection("audit_logs").document().set(
            {
                "action": action,
                "actorUid": actor.get("uid", ""),
                "actorEmail": actor.get("email", ""),
                "actorRole": actor.get("role", ""),
                "targetId": target_id,
                "summary": summary,
                "timestamp": utc_now(),
            }
        )
    except Exception:
        pass


def list_audit_logs() -> list[dict[str, Any]]:
    docs = list(db.collection("audit_logs").stream())
    items = [_serialize_doc(doc.id, doc.to_dict() or {}, "logId") for doc in docs]
    items.sort(key=lambda x: str(x.get("timestamp", "")), reverse=True)
    return items[:100]


def update_team_dependencies(
    team_id: str,
    dependencies: list[str],
    user: dict[str, Any],
) -> dict[str, Any]:
    team_ref = db.collection("teams").document(team_id)
    snap = team_ref.get()
    if not snap.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Team not found",
        )
    cleaned = [d for d in dependencies if d and d != team_id]
    updates = {"dependencies": cleaned, "updatedAt": utc_now()}
    team_ref.update(updates)
    _record_audit_event(
        "TEAM_DEPENDENCIES_UPDATED",
        user,
        team_id,
        f"Updated downstream dependencies for {team_id}",
    )
    return _serialize_doc(team_id, {**(snap.to_dict() or {}), **updates}, "teamId")


def _fetch_decision_nodes(decision_id: str) -> list[tuple[Any, dict[str, Any]]]:
    query = db.collection("ripple_nodes").where("decisionId", "==", decision_id).stream()
    return [(doc.reference, doc.to_dict() or {}) for doc in query]


def create_decision_with_nodes(
    user: dict[str, Any],
    req: CreateDecisionRequest,
) -> dict[str, Any]:
    teams = list_teams()
    valid_team_ids = {t["teamId"] for t in teams}

    if valid_team_ids and req.ownerTeamId not in valid_team_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid ownerTeamId: {req.ownerTeamId}",
        )

    if valid_team_ids:
        invalid_targets = [
            node.targetTeamId
            for node in req.nodes
            if node.targetTeamId not in valid_team_ids
        ]
        if invalid_targets:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid targetTeamId(s): {', '.join(sorted(set(invalid_targets)))}",
            )

    now = utc_now()
    decision_ref = db.collection("decisions").document()
    decision_data: dict[str, Any] = {
        "title": req.title,
        "summary": req.summary,
        "status": req.status,
        "ownerId": user["uid"],
        "ownerTeamId": req.ownerTeamId,
        "isConfidential": req.isConfidential,
        "createdAt": now,
        "updatedAt": now,
        "approvedAt": now if req.status == "approved" else None,
        "reversedAt": None,
    }

    node_status = "active" if req.status == "approved" else "pending"
    batch = db.batch()
    batch.set(decision_ref, decision_data)

    created_nodes: list[dict[str, Any]] = []
    for node in req.nodes:
        node_ref = db.collection("ripple_nodes").document()
        node_data: dict[str, Any] = {
            "decisionId": decision_ref.id,
            "targetTeamId": node.targetTeamId,
            "orderHop": node.orderHop,
            "consequence": node.consequence,
            "actionItem": node.actionItem,
            "ownerName": node.ownerName,
            "dueDate": node.dueDate,
            "acknowledged": False,
            "visibility": node.visibility,
            "reversalStep": node.reversalStep,
            "status": node_status,
            "createdAt": now,
            "updatedAt": now,
        }
        batch.set(node_ref, node_data)
        created_nodes.append(_serialize_doc(node_ref.id, node_data, "nodeId"))

    batch.commit()
    _record_audit_event(
        "DECISION_CREATED",
        user,
        decision_ref.id,
        f"Published decision '{req.title}' ({req.status})",
    )
    return {
        **_serialize_doc(decision_ref.id, decision_data, "decisionId"),
        "nodes": created_nodes,
    }


def _is_node_visible_to_member(node_data: dict[str, Any], user_team_id: str) -> bool:
    return (
        node_data.get("visibility") == "org_wide"
        or node_data.get("targetTeamId") == user_team_id
    )


def get_decision_for_user(decision_id: str, user: dict[str, Any]) -> dict[str, Any]:
    decision_snap = db.collection("decisions").document(decision_id).get()
    if not decision_snap.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Decision not found",
        )

    decision_data = decision_snap.to_dict() or {}
    node_pairs = _fetch_decision_nodes(decision_id)

    is_privileged = user.get("role") in ("admin", "manager") or (
        decision_data.get("ownerId") == user.get("uid")
    )

    if is_privileged:
        visible_nodes = [
            _serialize_doc(ref.id, data, "nodeId") for ref, data in node_pairs
        ]
    else:
        user_team_id = user.get("teamId", "")
        visible_nodes = [
            _serialize_doc(ref.id, data, "nodeId")
            for ref, data in node_pairs
            if _is_node_visible_to_member(data, user_team_id)
        ]
        if decision_data.get("isConfidential") and len(visible_nodes) == 0:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied to confidential decision",
            )

    return {
        **_serialize_doc(decision_snap.id, decision_data, "decisionId"),
        "nodes": visible_nodes,
    }


def list_decisions_for_user(user: dict[str, Any]) -> list[dict[str, Any]]:
    decision_snaps = list(db.collection("decisions").stream())
    role = user.get("role")
    uid = user.get("uid")
    user_team_id = user.get("teamId", "")

    if role in ("admin", "manager"):
        results = [
            _serialize_doc(snap.id, snap.to_dict() or {}, "decisionId")
            for snap in decision_snaps
        ]
        results.sort(key=lambda d: str(d.get("createdAt", "")), reverse=True)
        return results

    all_nodes = list(db.collection("ripple_nodes").stream())
    visible_decision_ids: set[str] = set()
    for node_snap in all_nodes:
        node_data = node_snap.to_dict() or {}
        if _is_node_visible_to_member(node_data, user_team_id):
            decision_id = node_data.get("decisionId")
            if decision_id:
                visible_decision_ids.add(decision_id)

    results = []
    for snap in decision_snaps:
        data = snap.to_dict() or {}
        if (
            data.get("ownerId") == uid
            or not data.get("isConfidential", False)
            or snap.id in visible_decision_ids
        ):
            results.append(_serialize_doc(snap.id, data, "decisionId"))

    results.sort(key=lambda d: str(d.get("createdAt", "")), reverse=True)
    return results


def list_my_ripples(user: dict[str, Any]) -> list[dict[str, Any]]:
    user_team_id = user.get("teamId", "")
    role = user.get("role", "")
    if not user_team_id:
        return []

    query = db.collection("ripple_nodes").where("targetTeamId", "==", user_team_id).stream()
    results: list[dict[str, Any]] = []

    for snap in query:
        data = snap.to_dict() or {}
        if data.get("status") == "pending":
            continue
        visibility = data.get("visibility", "need_to_know")
        if role == "member" and visibility not in ("org_wide", "need_to_know"):
            continue
        results.append(_serialize_doc(snap.id, data, "nodeId"))

    results.sort(key=lambda n: str(n.get("updatedAt", "")), reverse=True)
    return results


def transition_decision_status(
    decision_id: str,
    target_status: str,
    user: dict[str, Any],
) -> dict[str, Any]:
    decision_ref = db.collection("decisions").document(decision_id)
    decision_snap = decision_ref.get()
    if not decision_snap.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Decision not found",
        )

    decision_data = decision_snap.to_dict() or {}
    is_authorized = user.get("role") in ("admin", "manager") or (
        decision_data.get("ownerId") == user.get("uid")
    )
    if not is_authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to transition decision status",
        )

    current_status = decision_data.get("status")
    if current_status == "reversed" and target_status == "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot approve a reversed decision directly",
        )

    now = utc_now()
    decision_updates: dict[str, Any] = {
        "status": target_status,
        "updatedAt": now,
    }
    if target_status == "approved":
        decision_updates["approvedAt"] = now
        node_target_status = "active"
        audit_action = "DECISION_APPROVED"
    else:
        decision_updates["reversedAt"] = now
        node_target_status = "reversed"
        audit_action = "DECISION_REVERSED"

    node_pairs = _fetch_decision_nodes(decision_id)
    batch = db.batch()
    batch.update(decision_ref, decision_updates)

    updated_nodes: list[dict[str, Any]] = []
    for node_ref, node_data in node_pairs:
        batch.update(
            node_ref,
            {"status": node_target_status, "updatedAt": now},
        )
        updated_nodes.append(
            _serialize_doc(
                node_ref.id,
                {**node_data, "status": node_target_status, "updatedAt": now},
                "nodeId",
            )
        )

    batch.commit()
    _record_audit_event(
        audit_action,
        user,
        decision_id,
        f"Transitioned '{decision_data.get('title', decision_id)}' to {target_status}",
    )
    return {
        **_serialize_doc(
            decision_id,
            {**decision_data, **decision_updates},
            "decisionId",
        ),
        "nodes": updated_nodes,
    }


def acknowledge_ripple_node(node_id: str, user: dict[str, Any]) -> dict[str, Any]:
    node_ref = db.collection("ripple_nodes").document(node_id)
    node_snap = node_ref.get()
    if not node_snap.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Ripple node not found",
        )

    node_data = node_snap.to_dict() or {}
    is_authorized = user.get("role") in ("admin", "manager") or (
        user.get("teamId") == node_data.get("targetTeamId")
    )
    if not is_authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to acknowledge this ripple node",
        )

    now = utc_now()
    updates = {"acknowledged": True, "updatedAt": now}
    node_ref.update(updates)
    _record_audit_event(
        "RIPPLE_ACKNOWLEDGED",
        user,
        node_id,
        f"Acknowledged ripple impact for {node_data.get('targetTeamId')}",
    )
    return _serialize_doc(node_id, {**node_data, **updates}, "nodeId")


def complete_ripple_node(node_id: str, user: dict[str, Any]) -> dict[str, Any]:
    node_ref = db.collection("ripple_nodes").document(node_id)
    node_snap = node_ref.get()
    if not node_snap.exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Ripple node not found",
        )

    node_data = node_snap.to_dict() or {}
    is_authorized = user.get("role") in ("admin", "manager") or (
        user.get("teamId") == node_data.get("targetTeamId")
    )
    if not is_authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions to complete this ripple node",
        )

    if node_data.get("status") == "reversed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot complete a reversed ripple node",
        )

    now = utc_now()
    updates = {"status": "completed", "acknowledged": True, "updatedAt": now}
    node_ref.update(updates)
    _record_audit_event(
        "RIPPLE_COMPLETED",
        user,
        node_id,
        f"Completed ripple action item for {node_data.get('targetTeamId')}",
    )
    return _serialize_doc(node_id, {**node_data, **updates}, "nodeId")


def seed_hackathon_data(user: dict[str, Any]) -> dict[str, Any]:
    now = utc_now()
    teams_seed = [
        {
            "teamId": "team_product",
            "name": "Product",
            "lead": "Maya Lin",
            "dependencies": ["team_engineering", "team_pricing_finance", "team_sales"],
            "confidentialFields": ["roadmap_dates", "pricing_experiments"],
        },
        {
            "teamId": "team_engineering",
            "name": "Engineering",
            "lead": "Arjun Mehta",
            "dependencies": ["team_enterprise_ops", "team_customer_support"],
            "confidentialFields": ["security_vulnerabilities", "infra_spend"],
        },
        {
            "teamId": "team_pricing_finance",
            "name": "Pricing & Finance",
            "lead": "Elena Rostova",
            "dependencies": ["team_sales", "team_legal_compliance"],
            "confidentialFields": ["margin_thresholds", "arr_projections"],
        },
        {
            "teamId": "team_customer_support",
            "name": "Customer Support",
            "lead": "Marcus Vance",
            "dependencies": ["team_enterprise_ops"],
            "confidentialFields": ["escalation_slas"],
        },
        {
            "teamId": "team_legal_compliance",
            "name": "Legal & Compliance",
            "lead": "Priya Nair",
            "dependencies": ["team_enterprise_ops"],
            "confidentialFields": ["contract_terms", "regulatory_filings"],
        },
        {
            "teamId": "team_sales",
            "name": "Sales",
            "lead": "David Kim",
            "dependencies": ["team_customer_support", "team_legal_compliance"],
            "confidentialFields": ["enterprise_discounts", "pipeline_targets"],
        },
        {
            "teamId": "team_enterprise_ops",
            "name": "Enterprise Ops",
            "lead": "Sofia Alvarez",
            "dependencies": ["team_customer_support"],
            "confidentialFields": ["sovereign_keys", "runbook_tokens"],
        },
    ]

    decisions_seed = [
        {
            "decisionId": "dec_q4_usage_pricing",
            "title": "Q4 Enterprise Tier Usage-Based Pricing Shift",
            "summary": "Transition Enterprise accounts from flat annual seat licensing to hybrid base + metered API consumption tiers starting Q4.",
            "status": "approved",
            "ownerId": user["uid"],
            "ownerTeamId": "team_pricing_finance",
            "isConfidential": True,
            "createdAt": now,
            "updatedAt": now,
            "approvedAt": now,
            "reversedAt": None,
        },
        {
            "decisionId": "dec_deprecate_v1_rest",
            "title": "Deprecate Legacy v1 REST Endpoints in 30 Days",
            "summary": "Sunset unversioned v1 REST webhook and reporting endpoints in 30 days in favor of v3 GraphQL and streaming webhooks.",
            "status": "draft",
            "ownerId": user["uid"],
            "ownerTeamId": "team_engineering",
            "isConfidential": False,
            "createdAt": now,
            "updatedAt": now,
            "approvedAt": None,
            "reversedAt": None,
        },
        {
            "decisionId": "dec_eu_sovereign_cloud",
            "title": "EU Data Residency Sovereign Cloud Migration",
            "summary": "Isolate all EU enterprise telemetry, encryption keys, and inference workloads inside Frankfurt sovereign clusters.",
            "status": "approved",
            "ownerId": user["uid"],
            "ownerTeamId": "team_enterprise_ops",
            "isConfidential": True,
            "createdAt": now,
            "updatedAt": now,
            "approvedAt": now,
            "reversedAt": None,
        },
        {
            "decisionId": "dec_auto_renewal_lockin",
            "title": "Self-Serve Annual Plan Auto-Renewal Lock-in",
            "summary": "Enforce 60-day advance cancellation notice on self-serve annual subscriptions prior to renewal billing.",
            "status": "reversed",
            "ownerId": user["uid"],
            "ownerTeamId": "team_product",
            "isConfidential": False,
            "createdAt": now,
            "updatedAt": now,
            "approvedAt": now,
            "reversedAt": now,
        },
    ]

    batch = db.batch()
    teams_written = 0
    decisions_written = 0

    for team in teams_seed:
        ref = db.collection("teams").document(team["teamId"])
        batch.set(ref, team, merge=True)
        teams_written += 1

    for decision in decisions_seed:
        decision_id = decision["decisionId"]
        ref = db.collection("decisions").document(decision_id)
        if not ref.get().exists:
            payload = {k: v for k, v in decision.items() if k != "decisionId"}
            batch.set(ref, payload)
            decisions_written += 1

    batch.commit()
    _record_audit_event(
        "SEED_EXECUTED",
        user,
        "workspace",
        "Synchronized 7 enterprise teams and baseline decisions",
    )
    return {
        "seeded": True,
        "teamsCreated": teams_written,
        "decisionsCreated": decisions_written,
        "nodesCreated": 0,
    }
