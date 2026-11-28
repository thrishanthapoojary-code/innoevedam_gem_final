from typing import Literal, Optional
from pydantic import AliasChoices, BaseModel, ConfigDict, Field


class AnalyzeDecisionRequest(BaseModel):
    title: str
    summary: str
    ownerTeamId: str
    isConfidential: bool = False


class RippleNodeDraft(BaseModel):
    targetTeamId: str
    orderHop: Literal[1, 2]
    consequence: str
    actionItem: str
    ownerName: str = "Team Lead"
    dueDate: str = "2026-12-15"
    visibility: Literal["need_to_know", "org_wide"]
    reversalStep: str


class GeminiRippleAnalysis(BaseModel):
    nodes: list[RippleNodeDraft] = Field(default_factory=list)


class CreateDecisionRequest(BaseModel):
    title: str
    summary: str
    ownerTeamId: str
    isConfidential: bool
    status: Literal["draft", "approved"]
    nodes: list[RippleNodeDraft] = Field(default_factory=list)


class StatusTransitionRequest(BaseModel):
    status: Literal["approved", "reversed"]


class UpdateApiKeyRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    gemini_api_key: str = Field(
        validation_alias=AliasChoices("gemini_api_key", "geminiApiKey")
    )


class UpdateUserRequest(BaseModel):
    role: Optional[Literal["admin", "manager", "member"]] = None
    teamId: Optional[str] = None


class UpdateTeamDependenciesRequest(BaseModel):
    dependencies: list[str] = Field(default_factory=list)
