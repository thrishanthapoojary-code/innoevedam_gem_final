from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


UserRole = Literal["admin", "manager", "member"]
DecisionStatus = Literal["draft", "approved", "reversed"]
RippleVisibility = Literal["need_to_know", "org_wide"]
RippleStatus = Literal["pending", "active", "completed", "reversed"]


class UserProfile(BaseModel):
    uid: str
    email: str
    role: UserRole
    teamId: str
    createdAt: datetime
    updatedAt: datetime


class Team(BaseModel):
    teamId: str
    name: str
    dependencies: list[str] = Field(default_factory=list)
    confidentialFields: list[str] = Field(default_factory=list)


class Decision(BaseModel):
    decisionId: str | None = None
    title: str
    summary: str
    status: DecisionStatus = "draft"
    ownerId: str
    ownerTeamId: str
    isConfidential: bool = False
    createdAt: datetime
    updatedAt: datetime
    approvedAt: datetime | None = None
    reversedAt: datetime | None = None


class RippleNode(BaseModel):
    nodeId: str | None = None
    decisionId: str
    targetTeamId: str
    orderHop: Literal[1, 2]
    consequence: str
    actionItem: str
    visibility: RippleVisibility = "need_to_know"
    reversalStep: str
    status: RippleStatus = "pending"
    createdAt: datetime
    updatedAt: datetime


class ApiKeysConfig(BaseModel):
    geminiApiKey: str
    updatedBy: str
    updatedAt: datetime
