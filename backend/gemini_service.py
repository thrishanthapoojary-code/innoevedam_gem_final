from __future__ import annotations
import json
import os
import time
from datetime import datetime
from typing import Any
from fastapi import HTTPException, status
from google import genai
from google.genai import types
from config import CACHE_TTL_SECONDS, GEMINI_MODEL
from firebase_client import db
from models import AnalyzeDecisionRequest, GeminiRippleAnalysis, RippleNodeDraft

_cached_client: genai.Client | None = None
_cached_key: str = ""
_cache_expires_at: float = 0.0


def mask_api_key(key: str) -> str:
    cleaned = key.strip()
    if not cleaned:
        return ""
    if len(cleaned) >= 12:
        return f"{cleaned[:6]}...{cleaned[-4:]}"
    return f"{cleaned[:2]}...{cleaned[-2:]}" if len(cleaned) >= 5 else "••••••••"


def _serialize_timestamp(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def _read_key_record() -> tuple[str, str, str | None, str | None]:
    try:
        snap = db.collection("config").document("api_keys").get()
        if snap.exists:
            data = snap.to_dict() or {}
            fs_key = str(
                data.get("gemini_api_key") or data.get("geminiApiKey") or ""
            ).strip()
            updated_at = _serialize_timestamp(
                data.get("updated_at") or data.get("updatedAt")
            )
            updated_by = data.get("updated_by") or data.get("updatedBy")
            if fs_key:
                return fs_key, "firestore", updated_at, updated_by
    except HTTPException:
        raise
    except Exception:
        pass

    env_key = os.getenv("GEMINI_API_KEY", "").strip()
    if env_key:
        return env_key, "env", None, None

    return "", "none", None, None


def get_gemini_client(force_refresh: bool = False) -> genai.Client:
    global _cached_client, _cached_key, _cache_expires_at

    now_mono = time.monotonic()
    if (
        not force_refresh
        and _cached_client is not None
        and _cached_key
        and now_mono < _cache_expires_at
    ):
        return _cached_client

    key, _, _, _ = _read_key_record()
    if not key:
        _cached_client = None
        _cached_key = ""
        _cache_expires_at = 0.0
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No Gemini API key configured in Firestore config/api_keys or GEMINI_API_KEY.",
        )

    if force_refresh or _cached_client is None or key != _cached_key:
        _cached_client = genai.Client(api_key=key)
        _cached_key = key

    _cache_expires_at = now_mono + CACHE_TTL_SECONDS
    return _cached_client


def get_gemini_key_status() -> dict[str, Any]:
    key, source, updated_at, updated_by = _read_key_record()
    return {
        "configured": bool(key),
        "source": source,
        "key_preview": mask_api_key(key) if key else None,
        "updated_at": updated_at,
        "updated_by": updated_by,
        "cache_ttl_seconds": CACHE_TTL_SECONDS,
    }


def test_live_gemini_key() -> dict[str, Any]:
    client = get_gemini_client(force_refresh=True)
    start = time.perf_counter()
    try:
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents="Respond with the single word READY.",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gemini API validation failed: {exc}",
        ) from exc

    latency_ms = max(1, round((time.perf_counter() - start) * 1000))
    return {
        "status": "verified",
        "model": "gemini-2.5-flash",
        "latency_ms": latency_ms,
        "key_preview": mask_api_key(_cached_key),
        "sample": (response.text or "READY").strip()[:32],
    }


def deterministic_ripple_fallback(
    request: AnalyzeDecisionRequest,
    teams: list[dict[str, Any]],
) -> list[RippleNodeDraft]:
    team_map = {str(t.get("teamId")): t for t in teams if t.get("teamId")}
    owner_team = team_map.get(request.ownerTeamId, {})
    first_hop_ids = [
        str(dep)
        for dep in owner_team.get("dependencies", [])
        if str(dep) and str(dep) != request.ownerTeamId
    ]

    visibility = "need_to_know" if request.isConfidential else "org_wide"
    summary_ref = (
        "a confidential operational change" if request.isConfidential else request.title
    )

    nodes: list[RippleNodeDraft] = []
    seen: set[str] = {request.ownerTeamId}

    for dep_id in first_hop_ids:
        if dep_id in seen:
            continue
        seen.add(dep_id)
        team_obj = team_map.get(dep_id, {})
        team_name = team_obj.get("name", dep_id)
        nodes.append(
            RippleNodeDraft(
                targetTeamId=dep_id,
                orderHop=1,
                consequence=f"{team_name} has a direct dependency on {request.ownerTeamId} and is impacted by {summary_ref}.",
                actionItem=f"Review direct integration and operational readiness for {team_name}.",
                ownerName=team_obj.get("lead", "Team Lead"),
                visibility=visibility,
                reversalStep=f"Restore prior interface and workflow configuration for {team_name}.",
            )
        )

    for dep_id in first_hop_ids:
        second_hop_ids = team_map.get(dep_id, {}).get("dependencies", [])
        for second_id in second_hop_ids:
            second_str = str(second_id)
            if not second_str or second_str in seen:
                continue
            seen.add(second_str)
            team_obj = team_map.get(second_str, {})
            team_name = team_obj.get("name", second_str)
            nodes.append(
                RippleNodeDraft(
                    targetTeamId=second_str,
                    orderHop=2,
                    consequence=f"{team_name} experiences secondary downstream effects via {dep_id} from {summary_ref}.",
                    actionItem=f"Validate downstream schedules and handoffs for {team_name} after {dep_id} updates.",
                    ownerName=team_obj.get("lead", "Team Lead"),
                    visibility=visibility,
                    reversalStep=f"Revert downstream adjustments in {team_name} once {dep_id} rolls back.",
                )
            )

    return nodes


def _build_prompt(
    request: AnalyzeDecisionRequest,
    teams: list[dict[str, Any]],
) -> str:
    graph_payload = [
        {
            "teamId": t.get("teamId"),
            "name": t.get("name"),
            "lead": t.get("lead", "Team Lead"),
            "dependencies": t.get("dependencies", []),
            "confidentialFields": t.get("confidentialFields", []),
        }
        for t in teams
    ]
    decision_payload = request.model_dump()

    return (
        "Analyze the following organizational decision and team dependency graph.\n"
        "Map 1st-order (orderHop: 1) impacts for teams directly dependent on ownerTeamId, "
        "and 2nd-order (orderHop: 2) impacts for teams dependent on 1st-order teams.\n"
        "Rules:\n"
        "- Only use valid teamId values from the provided teams list.\n"
        "- Set visibility to 'need_to_know' whenever the decision or impact is sensitive or confidential; otherwise 'org_wide'.\n"
        "- If isConfidential is true, redact all sensitive numbers, budgets, headcount figures, compensation, or confidential details from consequence and actionItem.\n"
        "- Provide a concrete, actionable reversalStep for every node.\n\n"
        f"Decision:\n{json.dumps(decision_payload)}\n\n"
        f"Teams Graph:\n{json.dumps(graph_payload)}"
    )


def analyze_decision_ripples(
    request: AnalyzeDecisionRequest,
    teams: list[dict[str, Any]],
) -> list[RippleNodeDraft]:
    try:
        client = get_gemini_client()
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=_build_prompt(request, teams),
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=GeminiRippleAnalysis,
            ),
        )
        parsed = response.parsed
        if isinstance(parsed, GeminiRippleAnalysis) and parsed.nodes:
            return parsed.nodes
        if response.text:
            analysis = GeminiRippleAnalysis.model_validate_json(response.text)
            if analysis.nodes:
                return analysis.nodes
    except Exception:
        pass

    return deterministic_ripple_fallback(request, teams)
