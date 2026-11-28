export type WorkspaceRole = "admin" | "manager" | "member";

export type GeminiModelId =
  | "gemini-3.1-flash-lite"
  | "gemini-4-hydrogen"
  | "gemini-2.5-flash-lite"
  | "gemini-2.5-flash"
  | "gemini-4-neon"
  | "gemini-4-carbon";

export type GeminiApiMode =
  | "structured_impact_graph"
  | "executive_risk_audit"
  | "rapid_triage";

export type GeminiThinkingLevel = "LOW" | "MEDIUM" | "HIGH";

export interface GeminiEngineConfig {
  geminiModel: GeminiModelId;
  geminiApiMode: GeminiApiMode;
  thinkingLevel: GeminiThinkingLevel;
  updatedBy?: string;
  updatedAt?: string;
}

export interface GeminiModelOption {
  id: GeminiModelId;
  label: string;
  tier: string;
  billingTier: "free" | "paid";
  quotaHint: string;
  summary: string;
  supportsThinkingLevel: boolean;
}

export interface GeminiApiModeOption {
  id: GeminiApiMode;
  label: string;
  endpointLabel: string;
  description: string;
}

export const GEMINI_MODEL_OPTIONS: readonly GeminiModelOption[] = [
  {
    id: "gemini-3.1-flash-lite",
    label: "Gemini 3.1 Flash-Lite",
    tier: "Free Tier · Lowest Cost",
    billingTier: "free",
    quotaHint: "Highest free-tier RPD & fastest latency",
    summary:
      "Recommended default for long-lasting free-tier keys. Ultra-low token cost with rapid ripple scoring.",
    supportsThinkingLevel: false,
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Flash (Hydrogen)",
    tier: "Free Tier · Balanced Flash",
    billingTier: "free",
    quotaHint: "Generous free quota · structured JSON",
    summary:
      "Fast next-gen Flash model balancing structured multi-team analysis and durable free-tier usage.",
    supportsThinkingLevel: true,
  },
  {
    id: "gemini-2.5-flash-lite",
    label: "Gemini 2.5 Flash-Lite",
    tier: "Free Tier · Ultra-Cheap",
    billingTier: "free",
    quotaHint: "High-endurance budget Flash-Lite",
    summary:
      "Proven, economical Flash-Lite workhorse built for sustained high-volume triage on free keys.",
    supportsThinkingLevel: false,
  },
  {
    id: "gemini-2.5-flash",
    label: "Gemini 2.5 Flash",
    tier: "Free Tier · Workhorse Flash",
    billingTier: "free",
    quotaHint: "Durable free quota · rich checklists",
    summary:
      "Long-lasting general Flash model for detailed team dependencies, redaction, and rollback plans.",
    supportsThinkingLevel: false,
  },
  {
    id: "gemini-4-neon",
    label: "Gemini 4 Neon",
    tier: "Paid Tier · Deep Reasoning",
    billingTier: "paid",
    quotaHint: "Requires billing-enabled API key",
    summary:
      "Extended cross-team cascade reasoning for complex enterprise architecture shifts.",
    supportsThinkingLevel: true,
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon",
    tier: "Paid Tier · Flagship Audit",
    billingTier: "paid",
    quotaHint: "Requires billing-enabled API key",
    summary:
      "Maximum analytical depth for executive, legal, and regulatory compliance reviews.",
    supportsThinkingLevel: true,
  },
] as const;

export const GEMINI_API_MODE_OPTIONS: readonly GeminiApiModeOption[] = [
  {
    id: "structured_impact_graph",
    label: "Structured Impact Graph",
    endpointLabel: "generateContent · JSON Schema",
    description:
      "Maps 1st-order & 2nd-order team dependencies, tasks, and rollback steps.",
  },
  {
    id: "executive_risk_audit",
    label: "Executive Risk & Compliance Audit",
    endpointLabel: "generateContent · Deep Governance",
    description:
      "Prioritizes financial exposure, legal clauses, SLA ceilings, and redaction boundaries.",
  },
  {
    id: "rapid_triage",
    label: "Rapid Operational Triage",
    endpointLabel: "generateContent · Low-Latency",
    description:
      "Streamlined blast radius scoring and immediate team handoff checklists.",
  },
] as const;

export const THINKING_LEVEL_OPTIONS: readonly {
  id: GeminiThinkingLevel;
  label: string;
  detail: string;
}[] = [
  { id: "LOW", label: "Low", detail: "Fastest response" },
  { id: "MEDIUM", label: "Medium", detail: "Balanced depth" },
  { id: "HIGH", label: "High", detail: "Deepest verification" },
] as const;

export const DEFAULT_GEMINI_ENGINE_CONFIG: GeminiEngineConfig = {
  geminiModel: "gemini-3.1-flash-lite",
  geminiApiMode: "structured_impact_graph",
  thinkingLevel: "LOW",
};

const VALID_MODELS = new Set<string>(GEMINI_MODEL_OPTIONS.map((m) => m.id));
const VALID_API_MODES = new Set<string>(GEMINI_API_MODE_OPTIONS.map((m) => m.id));
const VALID_THINKING_LEVELS = new Set<string>(["LOW", "MEDIUM", "HIGH"]);

export function validateGeminiEngineConfig(
  input: Partial<Record<string, unknown>> | null | undefined
): GeminiEngineConfig {
  const rawModel =
    typeof input?.geminiModel === "string" ? input.geminiModel.trim() : "";
  const rawMode =
    typeof input?.geminiApiMode === "string" ? input.geminiApiMode.trim() : "";
  const rawThinking =
    typeof input?.thinkingLevel === "string"
      ? input.thinkingLevel.trim().toUpperCase()
      : "";

  const geminiModel: GeminiModelId = VALID_MODELS.has(rawModel)
    ? (rawModel as GeminiModelId)
    : DEFAULT_GEMINI_ENGINE_CONFIG.geminiModel;

  const geminiApiMode: GeminiApiMode = VALID_API_MODES.has(rawMode)
    ? (rawMode as GeminiApiMode)
    : DEFAULT_GEMINI_ENGINE_CONFIG.geminiApiMode;

  const thinkingLevel: GeminiThinkingLevel = VALID_THINKING_LEVELS.has(
    rawThinking
  )
    ? (rawThinking as GeminiThinkingLevel)
    : DEFAULT_GEMINI_ENGINE_CONFIG.thinkingLevel;

  return {
    geminiModel,
    geminiApiMode,
    thinkingLevel,
  };
}

export function formatFirestoreErrorForUi(err: unknown, fallback = "Operation failed."): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === "string"
      ? err
      : fallback;
  const trimmed = (raw || "").trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: string;
        operationType?: string;
        path?: string;
        authInfo?: { email?: string };
      };
      if (parsed.error) {
        const ctx = [
          parsed.operationType ? `${parsed.operationType.toUpperCase()}` : "",
          parsed.path ? `on ${parsed.path}` : "",
          parsed.authInfo?.email ? `(${parsed.authInfo.email})` : "",
        ]
          .filter(Boolean)
          .join(" ");
        return ctx ? `${parsed.error} — ${ctx}` : parsed.error;
      }
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export interface OnboardingRolePlan {
  assignedRole: WorkspaceRole;
  assignedStatus: "active";
  requiresAdminApprovalForRequestedRole: boolean;
  requestedRoleToQueue: WorkspaceRole | null;
}

/**
 * Resolves the workspace onboarding policy for any verified Google sign-in:
 * - Bootstrapped owner email receives immediate Admin role.
 * - Everyone else receives an immediate, pre-assigned active "member" role.
 * - If a user selects "manager" or "admin" during sign-in, they still enter
 *   immediately as an active "member" AND a pending role-upgrade request is
 *   queued for Admin approval in /admin.
 */
export function resolveOnboardingRolePlan(params: {
  email: string;
  emailVerified: boolean;
  bootstrappedAdminEmail: string;
  selectedRole?: WorkspaceRole;
  existingRole?: WorkspaceRole | null;
}): OnboardingRolePlan {
  const normalizedEmail = (params.email || "").trim().toLowerCase();
  const normalizedOwner = (params.bootstrappedAdminEmail || "")
    .trim()
    .toLowerCase();

  if (
    params.emailVerified &&
    normalizedEmail &&
    normalizedEmail === normalizedOwner
  ) {
    return {
      assignedRole: "admin",
      assignedStatus: "active",
      requiresAdminApprovalForRequestedRole: false,
      requestedRoleToQueue: null,
    };
  }

  const currentRole: WorkspaceRole = params.existingRole || "member";
  const desiredRole: WorkspaceRole =
    params.selectedRole === "admin" || params.selectedRole === "manager"
      ? params.selectedRole
      : "member";

  const roleRank: Record<WorkspaceRole, number> = {
    member: 0,
    manager: 1,
    admin: 2,
  };

  const needsApproval = roleRank[desiredRole] > roleRank[currentRole];

  return {
    assignedRole: currentRole,
    assignedStatus: "active",
    requiresAdminApprovalForRequestedRole: needsApproval,
    requestedRoleToQueue: needsApproval ? desiredRole : null,
  };
}

export type RoleGraphFormat =
  | "admin_governance_bar_trend"
  | "manager_velocity_matrix"
  | "member_dual_arc";

export interface RoleCapabilities {
  role: WorkspaceRole;
  canView3DOrbAndArteries: boolean;
  canViewApiStatus: boolean;
  canAccessStudio: boolean;
  canApproveOrReverseDecisions: boolean;
  canAccessManagerOps: boolean;
  canManageTeamDependencies: boolean;
  canTriageBlockedHandoffs: boolean;
  canInspectWorkspaceAuditLogs: boolean;
  canTestAiEngine: boolean;
  canManageApiKeysAndModels: boolean;
  canAccessAdminConsole: boolean;
  canManageMembersAndRequests: boolean;
  graphFormat: RoleGraphFormat;
}

/**
 * Enforces strict 3-tier access hierarchy: Member < Manager < Admin.
 * Every role has full visibility of the 3D Decision Orb, artery ripples, and API status.
 * Manager adds Decision Studio, Approval/Undo, Manager Operations (Dependency Topology,
 * Blocker Triage, Audit Trail, Live AI Health Probe).
 * Admin adds API Key Vault, Gemini Model Control, Role Approvals, Member Management, and DB Explorer.
 */
export function getRoleCapabilities(
  role: WorkspaceRole | string | null | undefined
): RoleCapabilities {
  const normalized: WorkspaceRole =
    role === "admin" || role === "manager" ? role : "member";

  if (normalized === "admin") {
    return {
      role: "admin",
      canView3DOrbAndArteries: true,
      canViewApiStatus: true,
      canAccessStudio: true,
      canApproveOrReverseDecisions: true,
      canAccessManagerOps: true,
      canManageTeamDependencies: true,
      canTriageBlockedHandoffs: true,
      canInspectWorkspaceAuditLogs: true,
      canTestAiEngine: true,
      canManageApiKeysAndModels: true,
      canAccessAdminConsole: true,
      canManageMembersAndRequests: true,
      graphFormat: "admin_governance_bar_trend",
    };
  }

  if (normalized === "manager") {
    return {
      role: "manager",
      canView3DOrbAndArteries: true,
      canViewApiStatus: true,
      canAccessStudio: true,
      canApproveOrReverseDecisions: true,
      canAccessManagerOps: true,
      canManageTeamDependencies: true,
      canTriageBlockedHandoffs: true,
      canInspectWorkspaceAuditLogs: true,
      canTestAiEngine: true,
      canManageApiKeysAndModels: false,
      canAccessAdminConsole: false,
      canManageMembersAndRequests: false,
      graphFormat: "manager_velocity_matrix",
    };
  }

  return {
    role: "member",
    canView3DOrbAndArteries: true,
    canViewApiStatus: true,
    canAccessStudio: false,
    canApproveOrReverseDecisions: false,
    canAccessManagerOps: false,
    canManageTeamDependencies: false,
    canTriageBlockedHandoffs: false,
    canInspectWorkspaceAuditLogs: false,
    canTestAiEngine: false,
    canManageApiKeysAndModels: false,
    canAccessAdminConsole: false,
    canManageMembersAndRequests: false,
    graphFormat: "member_dual_arc",
  };
}

export interface DecisionGraphPoint {
  decisionId: string;
  shortLabel: string;
  title: string;
  blastScore: number;
  readinessPct: number;
  status: string;
  blockedCount: number;
  nodeCount: number;
}

export function buildAdminDecisionGraphSeries(
  decisions: Array<{
    decisionId: string;
    title: string;
    blastRadiusScore: number;
    status: string;
    nodes?: Array<{
      status: string;
      blocked?: boolean;
      tasks?: Array<{ done: boolean }>;
    }>;
  }>
): DecisionGraphPoint[] {
  return decisions.slice(0, 6).map((d, idx) => {
    const nodes = d.nodes || [];
    let readinessPct = 100;
    if (nodes.length > 0) {
      const totalPct = nodes.reduce((sum, n) => {
        if (n.status === "completed") return sum + 100;
        const tasks = n.tasks || [];
        if (tasks.length === 0) return sum + (n.status === "active" ? 35 : 0);
        const done = tasks.filter((t) => t.done).length;
        return sum + Math.round((done / tasks.length) * 100);
      }, 0);
      readinessPct = Math.round(totalPct / nodes.length);
    }
    const blockedCount = nodes.filter(
      (n) => Boolean(n.blocked) && n.status !== "completed"
    ).length;

    const words = (d.title || `D${idx + 1}`).trim().split(/\s+/).filter(Boolean);
    const shortLabel =
      words.length >= 2
        ? `${words[0].slice(0, 4)} ${words[1].slice(0, 4)}`.toUpperCase()
        : (words[0] || `DEC ${idx + 1}`).slice(0, 8).toUpperCase();

    return {
      decisionId: d.decisionId,
      shortLabel,
      title: d.title,
      blastScore: Math.max(0, Math.min(100, Math.round(d.blastRadiusScore || 0))),
      readinessPct: Math.max(0, Math.min(100, readinessPct)),
      status: d.status,
      blockedCount,
      nodeCount: nodes.length,
    };
  });
}

export interface ManagerTeamVelocityPoint {
  teamId: string;
  shortCode: string;
  teamName: string;
  color: string;
  completionPct: number;
  dependencyCount: number;
  orderHop: 0 | 1 | 2 | 3;
  blocked: boolean;
  status: string;
}

export function buildManagerTeamVelocitySeries(
  teams: Array<{
    teamId: string;
    shortCode: string;
    name: string;
    color: string;
    dependencies?: string[];
  }>,
  decision: {
    ownerTeamId?: string;
    nodes?: Array<{
      targetTeamId: string;
      orderHop: number;
      status: string;
      blocked?: boolean;
      tasks?: Array<{ done: boolean }>;
    }>;
  } | null
): ManagerTeamVelocityPoint[] {
  const nodeByTeam = new Map(
    (decision?.nodes || []).map((n) => [n.targetTeamId, n])
  );

  return teams.map((team) => {
    const node = nodeByTeam.get(team.teamId);
    const isOrigin = decision?.ownerTeamId === team.teamId && !node;
    let completionPct = 100;
    if (node) {
      if (node.status === "completed") {
        completionPct = 100;
      } else {
        const tasks = node.tasks || [];
        completionPct =
          tasks.length > 0
            ? Math.round(
                (tasks.filter((t) => t.done).length / tasks.length) * 100
              )
            : node.status === "active"
            ? 30
            : 0;
      }
    }

    return {
      teamId: team.teamId,
      shortCode: team.shortCode || team.name.slice(0, 3).toUpperCase(),
      teamName: team.name,
      color: team.color || "#EA8C2A",
      completionPct: Math.max(0, Math.min(100, completionPct)),
      dependencyCount: (team.dependencies || []).length,
      orderHop: node
        ? node.orderHop === 2
          ? 2
          : 1
        : isOrigin
        ? 0
        : 3,
      blocked: Boolean(node?.blocked && node?.status !== "completed"),
      status: node ? node.status : isOrigin ? "origin" : "synced",
    };
  });
}

export interface GeminiBestMethod {
  title: string;
  summary: string;
  whyBest: string;
  steps: string[];
  riskGuardrail: string;
}

export interface GeminiAnalyzedRippleNode {
  targetTeamId: string;
  orderHop: 1 | 2;
  consequence: string;
  redactedConsequence: string;
  actionItem: string;
  tasks: { id: string; label: string; done: boolean }[];
  ownerName: string;
  dueDate: string;
  visibility: "need_to_know" | "org_wide";
  reversalStep: string;
  reversalPlaybook: string[];
}

export interface GeminiDecisionAnalysisPayload {
  engine: "gemini_live";
  model: string;
  apiMode: string;
  thinkingLevel: string;
  latencyMs?: number;
  simpleDescription: string;
  whatWillHappenSummary: string;
  whatWillHappen: string[];
  bestMethod: GeminiBestMethod;
  blastRadiusScore: number;
  blastRadiusLabel: string;
  approvalRecommendation:
    | "APPROVE"
    | "APPROVE_WITH_GUARDRAILS"
    | "HOLD_FOR_REVIEW";
  executiveRecommendation: string;
  nodes: GeminiAnalyzedRippleNode[];
}

/**
 * Strictly validates that an analysis payload came from a live Gemini API
 * call with real simple description, what-will-happen timeline, best method,
 * and team ripple nodes. Rejects simulated/fallback or empty responses.
 */
export function validateLiveGeminiAnalysis(
  raw: unknown
): GeminiDecisionAnalysisPayload {
  if (!raw || typeof raw !== "object") {
    throw new Error("Gemini API returned an empty or malformed response.");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.engine !== "gemini_live") {
    if (typeof obj.engine === "string" && obj.engine.trim().length > 0) {
      throw new Error(
        `Backend returned an outdated "${obj.engine}" payload instead of live Gemini output. Restart or reload the app server and retry.`
      );
    }
    throw new Error(
      "The /api/decisions/analyze endpoint did not return a live Gemini payload. Connect a Gemini API key in Admin Panel > API Keys and verify the server is running."
    );
  }

  const simpleDescription =
    typeof obj.simpleDescription === "string"
      ? obj.simpleDescription.trim()
      : "";
  const whatWillHappenSummary =
    typeof obj.whatWillHappenSummary === "string"
      ? obj.whatWillHappenSummary.trim()
      : "";
  const whatWillHappen = Array.isArray(obj.whatWillHappen)
    ? obj.whatWillHappen
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  const rawMethod =
    obj.bestMethod && typeof obj.bestMethod === "object"
      ? (obj.bestMethod as Record<string, unknown>)
      : null;
  const bestMethodTitle =
    rawMethod && typeof rawMethod.title === "string"
      ? rawMethod.title.trim()
      : "";
  const bestMethodSummary =
    rawMethod && typeof rawMethod.summary === "string"
      ? rawMethod.summary.trim()
      : "";
  const bestMethodWhy =
    rawMethod && typeof rawMethod.whyBest === "string"
      ? rawMethod.whyBest.trim()
      : "";
  const bestMethodGuardrail =
    rawMethod && typeof rawMethod.riskGuardrail === "string"
      ? rawMethod.riskGuardrail.trim()
      : "";
  const bestMethodSteps =
    rawMethod && Array.isArray(rawMethod.steps)
      ? rawMethod.steps
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
      : [];

  if (!simpleDescription || whatWillHappen.length === 0 || !bestMethodTitle || !bestMethodSummary) {
    throw new Error(
      "Gemini response was missing required plain-language summary, outcomes, or best method fields."
    );
  }

  const nodes = Array.isArray(obj.nodes)
    ? (obj.nodes as GeminiAnalyzedRippleNode[]).filter(
        (n) =>
          n &&
          typeof n.targetTeamId === "string" &&
          n.targetTeamId.trim().length > 0 &&
          typeof n.consequence === "string" &&
          n.consequence.trim().length > 0
      )
    : [];

  if (nodes.length === 0) {
    throw new Error(
      "Gemini did not return any impacted team nodes for this decision."
    );
  }

  const rec = String(obj.approvalRecommendation || "APPROVE_WITH_GUARDRAILS").toUpperCase();
  const approvalRecommendation: GeminiDecisionAnalysisPayload["approvalRecommendation"] =
    rec === "APPROVE" || rec === "HOLD_FOR_REVIEW"
      ? rec
      : "APPROVE_WITH_GUARDRAILS";

  const blastRadiusScore = Math.max(
    1,
    Math.min(100, Math.round(Number(obj.blastRadiusScore) || 50))
  );

  return {
    engine: "gemini_live",
    model: typeof obj.model === "string" && obj.model.trim() ? obj.model.trim() : "gemini-3.1-flash-lite",
    apiMode:
      typeof obj.apiMode === "string" && obj.apiMode.trim()
        ? obj.apiMode.trim()
        : "structured_impact_graph",
    thinkingLevel:
      typeof obj.thinkingLevel === "string" && obj.thinkingLevel.trim()
        ? obj.thinkingLevel.trim()
        : "LOW",
    latencyMs:
      typeof obj.latencyMs === "number" && Number.isFinite(obj.latencyMs)
        ? Math.max(0, Math.round(obj.latencyMs))
        : undefined,
    simpleDescription,
    whatWillHappenSummary: whatWillHappenSummary || whatWillHappen[0],
    whatWillHappen,
    bestMethod: {
      title: bestMethodTitle,
      summary: bestMethodSummary,
      whyBest: bestMethodWhy || bestMethodSummary,
      steps: bestMethodSteps,
      riskGuardrail: bestMethodGuardrail,
    },
    blastRadiusScore,
    blastRadiusLabel:
      typeof obj.blastRadiusLabel === "string" && obj.blastRadiusLabel.trim()
        ? obj.blastRadiusLabel.trim()
        : "Gemini Impact Assessment",
    approvalRecommendation,
    executiveRecommendation:
      typeof obj.executiveRecommendation === "string" &&
      obj.executiveRecommendation.trim()
        ? obj.executiveRecommendation.trim()
        : bestMethodSummary,
    nodes,
  };
}

/**
 * Formats the live Gemini analysis into a compact recommendation summary
 * that fits safely inside the 1000-character Firestore `aiRecommendation` field.
 */
export function formatAiRecommendationForSave(
  analysis: GeminiDecisionAnalysisPayload
): string {
  const parts = [
    `[${analysis.approvalRecommendation}]`,
    analysis.simpleDescription,
    `Best Method (${analysis.bestMethod.title}): ${analysis.bestMethod.summary}`,
  ];
  return parts.join(" ").trim().slice(0, 980);
}

export function looksLikeGeminiApiKey(raw: string): boolean {
  return /^(AIza|AQ\.)/.test((raw || "").trim());
}

export interface NotificationVisibilityInput {
  recipientScope: "boss" | "users" | "user";
  recipientUid?: string;
  actorUid: string;
  readBy: string[];
}

/**
 * Determines whether a notification belongs in the signed-in viewer's feed:
 * - "boss": shown to Admin & Manager users (when triggered by another user).
 * - "users": shown to workspace users when added/published by a boss (excluding the author).
 * - "user": shown specifically to `recipientUid`.
 */
export function isNotificationVisibleToUser(
  notif: NotificationVisibilityInput,
  viewer: { uid: string; role: WorkspaceRole } | null | undefined
): boolean {
  if (!viewer?.uid) return false;
  if (notif.recipientScope === "boss") {
    return (
      (viewer.role === "admin" || viewer.role === "manager") &&
      notif.actorUid !== viewer.uid
    );
  }
  if (notif.recipientScope === "user") {
    return notif.recipientUid === viewer.uid;
  }
  return notif.actorUid !== viewer.uid;
}

export function isNotificationUnreadForUser(
  notif: NotificationVisibilityInput,
  viewerUid: string | null | undefined
): boolean {
  if (!viewerUid) return false;
  return !Array.isArray(notif.readBy) || !notif.readBy.includes(viewerUid);
}

