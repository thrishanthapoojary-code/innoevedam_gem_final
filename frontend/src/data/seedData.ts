// Seed data and deterministic local preview store for demo mode.

export type UserRole = "admin" | "manager" | "member";
export type DecisionLifecycle =
  | "approved"
  | "pending_approval"
  | "reversed"
  | "draft";
export type DisclosureClassification =
  | "CONFIDENTIAL - EXEC/LEGAL ONLY"
  | "SCOPED TEAM"
  | "ORG-WIDE";
export type VisibilityScope = "need_to_know" | "org_wide";
export type NodeStatus = "pending" | "active" | "completed" | "reversed";

export interface TeamRecord {
  teamId: string;
  name: string;
  shortCode: string;
  lead: string;
  leadTitle: string;
  initials: string;
  sla: string;
  headcount: number;
  color: string;
  dependencies: string[];
  confidentialFields: string[];
}

export interface ActionTask {
  id: string;
  label: string;
  done: boolean;
}

export interface RippleNodeRecord {
  nodeId: string;
  decisionId: string;
  targetTeamId: string;
  orderHop: 1 | 2;
  consequence: string;
  redactedConsequence: string;
  actionItem: string;
  tasks: ActionTask[];
  ownerName: string;
  dueDate: string;
  slaCountdown: string;
  acknowledged: boolean;
  blocked: boolean;
  blockerReason?: string;
  visibility: VisibilityScope;
  reversalStep: string;
  reversalPlaybook: string[];
  status: NodeStatus;
  isRedacted?: boolean;
  completionPct?: number;
  decisionTitle?: string;
  decisionStatus?: DecisionLifecycle;
  decisionClassification?: DisclosureClassification;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionRecord {
  decisionId: string;
  title: string;
  summary: string;
  status: DecisionLifecycle;
  ownerId: string;
  ownerTeamId: string;
  isConfidential: boolean;
  classification: DisclosureClassification;
  blastRadiusScore: number;
  blastRadiusLabel: string;
  affectedHeadcount: number;
  financialExposure: string;
  slaExposure: string;
  aiRecommendation?: string;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  reversedAt: string | null;
  nodes?: RippleNodeRecord[];
}

export interface WorkspaceUser {
  uid: string;
  email: string;
  name: string;
  initials: string;
  title: string;
  role: UserRole;
  teamId: string;
  status?: "active" | "pending" | "disabled";
  photoURL?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AccessRequestRecord {
  requestId: string;
  requesterUid: string;
  email: string;
  name: string;
  requestedTeamId: string;
  requestedRole: UserRole;
  note: string;
  status: "pending" | "approved" | "rejected";
  reviewedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminIntegrationKeyRecord {
  keyId: string;
  label: string;
  provider: string;
  environment: "production" | "staging" | "sandbox";
  keyPreview: string;
  fingerprint: string;
  status: "active" | "revoked";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  logId: string;
  action: string;
  category: "approval" | "reversal" | "execution" | "governance";
  actorUid?: string;
  actorEmail: string;
  actorRole: UserRole;
  targetId: string;
  summary: string;
  timestamp: string;
}

export interface TickerActivity {
  id: string;
  teamName: string;
  teamColor: string;
  message: string;
  relativeTime: string;
  severity: "cyan" | "amber" | "crimson" | "emerald";
}

export type NotificationCategory =
  | "user_accepted"
  | "user_completed"
  | "user_request"
  | "boss_added_decision"
  | "boss_added_user"
  | "boss_updated_role";

export type NotificationRecipientScope = "boss" | "users" | "user";

export interface NotificationRecord {
  notifId: string;
  category: NotificationCategory;
  recipientScope: NotificationRecipientScope;
  recipientUid?: string;
  targetTeamIds: string[];
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  title: string;
  message: string;
  severity: "cyan" | "amber" | "emerald" | "crimson";
  route: string;
  targetId: string;
  readBy: string[];
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = "ripple_awwwards_store_v4";

export const PERSONA_SIMULATORS: WorkspaceUser[] = [
  {
    uid: "usr_exec_maya",
    email: "maya.lin@ripple.ai",
    name: "Maya Lin",
    initials: "ML",
    title: "System Admin · VP Product Ops",
    role: "admin",
    teamId: "team_product_ops",
  },
  {
    uid: "usr_admin_sofia",
    email: "sofia.alvarez@ripple.ai",
    name: "Sofia Alvarez",
    initials: "SA",
    title: "CISO · Admin Access",
    role: "admin",
    teamId: "team_security_infra",
  },
  {
    uid: "usr_lead_elena",
    email: "elena.rostova@ripple.ai",
    name: "Elena Rostova",
    initials: "ER",
    title: "Billing & Pricing Lead",
    role: "manager",
    teamId: "team_billing_pricing",
  },
  {
    uid: "usr_agent_marcus",
    email: "marcus.vance@ripple.ai",
    name: "Marcus Vance",
    initials: "MV",
    title: "Support Agent (Scoped Member)",
    role: "member",
    teamId: "team_customer_support",
  },
  {
    uid: "usr_rep_david",
    email: "david.kim@ripple.ai",
    name: "David Kim",
    initials: "DK",
    title: "Enterprise Sales AE (Scoped Member)",
    role: "member",
    teamId: "team_enterprise_sales",
  },
  {
    uid: "usr_lead_priya",
    email: "priya.nair@ripple.ai",
    name: "Priya Nair",
    initials: "PN",
    title: "General Counsel (Legal Lead)",
    role: "manager",
    teamId: "team_legal_compliance",
  },
];

export type DemoRole = "member" | "manager";

export const DEMO_ACCOUNTS: Record<DemoRole, WorkspaceUser> = {
  manager: { ...PERSONA_SIMULATORS[2], status: "active" },
  member: { ...PERSONA_SIMULATORS[3], status: "active" },
};

export function computeCompletionPct(node: RippleNodeRecord): number {
  if (node.status === "completed") return 100;
  if (!node.tasks || node.tasks.length === 0) {
    return node.acknowledged ? 45 : 15;
  }
  const doneCount = node.tasks.filter((t) => t.done).length;
  return Math.round((doneCount / node.tasks.length) * 100);
}

export function formatDualTimestamp(isoString?: string | null): {
  utc: string;
  ist: string;
} {
  if (!isoString) return { utc: "—", ist: "—" };
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return { utc: String(isoString), ist: String(isoString) };
  }
  const utc = date.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const ist = `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}:${map.second} IST`;
  return { utc, ist };
}

export const INITIAL_TICKER_FEED: TickerActivity[] = [
  {
    id: "tk_1",
    teamName: "Billing & Pricing",
    teamColor: "#10B981",
    message: "Billing & Pricing acknowledged Q4 Usage Tier ledger schema • 2m ago",
    relativeTime: "2m ago",
    severity: "emerald",
  },
  {
    id: "tk_2",
    teamName: "Customer Support",
    teamColor: "#38BDF8",
    message: "Support escalated SLA quota-grace blocker on Q4 Pricing Shift • 6m ago",
    relativeTime: "6m ago",
    severity: "amber",
  },
  {
    id: "tk_3",
    teamName: "Legal & Compliance",
    teamColor: "#F472B6",
    message: "Legal executed California ARL Auto-Renewal rollback clause • 14m ago",
    relativeTime: "14m ago",
    severity: "crimson",
  },
  {
    id: "tk_4",
    teamName: "Core Platform",
    teamColor: "#06B6D4",
    message: "Core Platform verified <11ms p99 latency on Kafka usage meter • 21m ago",
    relativeTime: "21m ago",
    severity: "cyan",
  },
];

export interface EnterpriseStore {
  teams: TeamRecord[];
  decisions: DecisionRecord[];
  nodes: RippleNodeRecord[];
  users: WorkspaceUser[];
  auditLogs: AuditLogEntry[];
  accessRequests?: AccessRequestRecord[];
  integrationKeys?: AdminIntegrationKeyRecord[];
  maskedGeminiKey: string;
}

export function buildSeedStore(): EnterpriseStore {
  return {
    maskedGeminiKey: "AIza••••••••9Q4k",
    teams: [
      {
        teamId: "team_core_platform",
        name: "Core Platform",
        shortCode: "PLT",
        lead: "Arjun Mehta",
        leadTitle: "Principal Systems Architect",
        initials: "AM",
        sla: "99.99% · 15m Sev-1",
        headcount: 34,
        color: "#06B6D4",
        dependencies: ["team_security_infra", "team_dev_relations", "team_customer_support"],
        confidentialFields: ["gateway_unit_cogs", "zero_day_cve_backlog"],
      },
      {
        teamId: "team_billing_pricing",
        name: "Billing & Pricing",
        shortCode: "BIL",
        lead: "Elena Rostova",
        leadTitle: "VP Revenue Architecture",
        initials: "ER",
        sla: "99.95% · T+0 Ledger",
        headcount: 18,
        color: "#10B981",
        dependencies: ["team_enterprise_sales", "team_legal_compliance", "team_core_platform"],
        confidentialFields: ["gross_margin_floors", "q4_arr_board_commit"],
      },
      {
        teamId: "team_enterprise_sales",
        name: "Enterprise Sales",
        shortCode: "SLS",
        lead: "David Kim",
        leadTitle: "SVP Global Enterprise",
        initials: "DK",
        sla: "4h Deal-Desk Turnaround",
        headcount: 42,
        color: "#F59E0B",
        dependencies: ["team_customer_support", "team_legal_compliance", "team_product_ops"],
        confidentialFields: ["fortune100_discount_bands", "at_risk_renewals"],
      },
      {
        teamId: "team_customer_support",
        name: "Customer Support",
        shortCode: "SUP",
        lead: "Marcus Vance",
        leadTitle: "Director Global CX",
        initials: "MV",
        sla: "12m First-Response",
        headcount: 29,
        color: "#38BDF8",
        dependencies: ["team_product_ops", "team_dev_relations"],
        confidentialFields: ["sev1_sla_credit_ledger"],
      },
      {
        teamId: "team_legal_compliance",
        name: "Legal & Compliance",
        shortCode: "LGL",
        lead: "Priya Nair",
        leadTitle: "General Counsel & DPO",
        initials: "PN",
        sla: "24h Regulatory Gate",
        headcount: 12,
        color: "#F472B6",
        dependencies: ["team_security_infra", "team_enterprise_sales"],
        confidentialFields: ["bafin_dora_filings", "indemnity_cap_exceptions"],
      },
      {
        teamId: "team_security_infra",
        name: "Security & Infra",
        shortCode: "SEC",
        lead: "Sofia Alvarez",
        leadTitle: "CISO & Sovereign SRE",
        initials: "SA",
        sla: "99.99% · HSM Zero-Trust",
        headcount: 24,
        color: "#A78BFA",
        dependencies: ["team_core_platform", "team_legal_compliance"],
        confidentialFields: ["byok_hsm_ceremony_logs", "pen_test_findings"],
      },
      {
        teamId: "team_dev_relations",
        name: "Developer Relations",
        shortCode: "DEV",
        lead: "Liam O'Connor",
        leadTitle: "Head of DX & Ecosystem",
        initials: "LO",
        sla: "48h SDK Parity",
        headcount: 14,
        color: "#34D399",
        dependencies: ["team_customer_support", "team_enterprise_sales"],
        confidentialFields: ["partner_deprecation_waivers"],
      },
      {
        teamId: "team_product_ops",
        name: "Product Ops",
        shortCode: "OPS",
        lead: "Maya Lin",
        leadTitle: "VP Product Operations",
        initials: "ML",
        sla: "T-7d Launch Readiness",
        headcount: 16,
        color: "#818CF8",
        dependencies: ["team_billing_pricing", "team_core_platform", "team_dev_relations"],
        confidentialFields: ["unannounced_tier_packaging"],
      },
    ],
    decisions: [
      {
        decisionId: "dec_q4_usage_pricing",
        title: "Q4 Enterprise Tier Usage-Based Pricing Shift",
        summary:
          "Transition Fortune 500 cohorts from flat annual seat licensing ($48k base) to hybrid platform commit + metered API event consumption ($0.42 / 10k events) with real-time burst guardrails.",
        status: "approved",
        ownerId: "usr_exec_maya",
        ownerTeamId: "team_billing_pricing",
        isConfidential: true,
        classification: "CONFIDENTIAL - EXEC/LEGAL ONLY",
        blastRadiusScore: 88,
        blastRadiusLabel: "88/100 High Impact",
        affectedHeadcount: 142,
        financialExposure: "$6.8M Q4 Renewal Pipeline",
        slaExposure: "<15ms Gateway Metering Overhead",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T13:20:00.000Z",
        approvedAt: "2026-11-27T14:20:00.000Z",
        reversedAt: null,
      },
      {
        decisionId: "dec_deprecate_v1_rest",
        title: "Deprecate Legacy v1 REST Endpoints in 30 Days",
        summary:
          "Sunset unversioned /v1/events polling endpoints within 30 days in favor of /v3 streaming webhooks & typed SDKs to eliminate 38% edge gateway tail-latency.",
        status: "pending_approval",
        ownerId: "usr_lead_elena",
        ownerTeamId: "team_core_platform",
        isConfidential: false,
        classification: "SCOPED TEAM",
        blastRadiusScore: 81,
        blastRadiusLabel: "81/100 High Impact",
        affectedHeadcount: 96,
        financialExposure: "142 Active Enterprise Integrations",
        slaExposure: "99.95% Webhook Cutover Parity",
        createdAt: "2026-11-27T16:40:00.000Z",
        updatedAt: "2026-11-28T14:10:00.000Z",
        approvedAt: null,
        reversedAt: null,
      },
      {
        decisionId: "dec_auto_renewal_lockin",
        title: "Self-Serve Annual Plan 60-Day Auto-Renewal Lock-in",
        summary:
          "Enforced a 60-day advance non-renewal lock window on self-serve annual subscriptions; reversed following elevated billing disputes and California ARL click-to-cancel review.",
        status: "reversed",
        ownerId: "usr_exec_maya",
        ownerTeamId: "team_product_ops",
        isConfidential: false,
        classification: "ORG-WIDE",
        blastRadiusScore: 74,
        blastRadiusLabel: "74/100 Active Rollback",
        affectedHeadcount: 64,
        financialExposure: "$84K Disputed ARR Batch Credit",
        slaExposure: "T+24h Stripe Portal Unlock",
        createdAt: "2026-11-20T11:00:00.000Z",
        updatedAt: "2026-11-28T13:05:00.000Z",
        approvedAt: "2026-11-21T15:00:00.000Z",
        reversedAt: "2026-11-28T13:05:00.000Z",
      },
      {
        decisionId: "dec_eu_sovereign_ai",
        title: "EU Sovereign AI Inference Cluster Cutover (Frankfurt)",
        summary:
          "Isolate all DACH & EU regulated banking/healthcare tenants onto dedicated Frankfurt bare-metal GPU & BYOK HSM clusters with zero trans-Atlantic telemetry fallback.",
        status: "draft",
        ownerId: "usr_exec_maya",
        ownerTeamId: "team_security_infra",
        isConfidential: true,
        classification: "CONFIDENTIAL - EXEC/LEGAL ONLY",
        blastRadiusScore: 92,
        blastRadiusLabel: "92/100 Critical Scope",
        affectedHeadcount: 118,
        financialExposure: "€4.2M Regulated DACH Pipeline",
        slaExposure: "Zero Cross-Region Failover · DORA",
        createdAt: "2026-11-28T08:30:00.000Z",
        updatedAt: "2026-11-28T14:40:00.000Z",
        approvedAt: null,
        reversedAt: null,
      },
    ],
    nodes: [
      {
        nodeId: "rn_q4_1_plt",
        decisionId: "dec_q4_usage_pricing",
        targetTeamId: "team_core_platform",
        orderHop: 1,
        consequence:
          "API Gateway must emit idempotent Kafka usage-metering envelopes (<12ms p99 overhead) and enforce soft/hard burst quotas at 90% and 115% tier thresholds.",
        redactedConsequence:
          "Core API Gateway requires real-time tenant consumption telemetry hooks for Q4 tier launch.",
        actionItem:
          "Deploy Kafka metering aggregator + hourly Stripe Billing Meter reconciliation.",
        tasks: [
          { id: "t1", label: "Deploy idempotent Kafka event meter at Envoy edge", done: true },
          { id: "t2", label: "Wire hourly Stripe Billing Meter webhook sync", done: true },
          { id: "t3", label: "Verify 115% burst-grace circuit breaker in staging", done: false },
        ],
        ownerName: "Arjun Mehta",
        dueDate: "2026-12-06",
        slaCountdown: "T-08d 04h",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Toggle `billing.metered_ingest_v4=false` and revert entitlement checks to seat-count Redis cache.",
        reversalPlaybook: [
          "Flip LaunchDarkly kill-switch `billing.metered_ingest_v4=false` across all regions.",
          "Re-bind gateway entitlement middleware to legacy Redis flat-seat counters.",
          "Pause Stripe meter ingestion worker and archive unbilled usage ledger snapshot.",
        ],
        status: "active",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T13:20:00.000Z",
      },
      {
        nodeId: "rn_q4_1_sls",
        decisionId: "dec_q4_usage_pricing",
        targetTeamId: "team_enterprise_sales",
        orderHop: 1,
        consequence:
          "34 Q4 Enterprise renewals ($6.8M pipeline, 68% gross margin floor, max 14% volume discount) must transition to hybrid commit-plus-overage order forms.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Enterprise Q4 renewal order forms transitioning to hybrid consumption templates.",
        actionItem:
          "Enable Salesforce CPQ hybrid usage calculator and grandfathering rules for pre-Dec 15 renewals.",
        tasks: [
          { id: "t1", label: "Publish CPQ hybrid commit + overage SKU bundle", done: true },
          { id: "t2", label: "Certify 28 Enterprise AEs on consumption calculator", done: true },
          { id: "t3", label: "Audit 12 late-stage Fortune 500 redlines with Deal Desk", done: false },
        ],
        ownerName: "David Kim",
        dueDate: "2026-12-04",
        slaCountdown: "T-06d 11h",
        acknowledged: true,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Lock CPQ usage SKU bundle and re-enable FY26 Flat Enterprise Seat order forms.",
        reversalPlaybook: [
          "Freeze hybrid usage SKU bundle in Salesforce CPQ catalog.",
          "Re-activate FY26 Flat Enterprise Seat Order Form template.",
          "Issue revised flat-rate quotes to all 12 in-flight Q4 enterprise prospects.",
        ],
        status: "active",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T13:20:00.000Z",
      },
      {
        nodeId: "rn_q4_1_lgl",
        decisionId: "dec_q4_usage_pricing",
        targetTeamId: "team_legal_compliance",
        orderHop: 1,
        consequence:
          "MSA Section 4.2 requires telemetry dispute SLA windows and a $180k annual overage cap exhibit for Tier-1 regulated financial institutions.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Enterprise MSA billing schedule updated with metered overage definitions.",
        actionItem:
          "Execute Enterprise Consumption Addendum v2.4 and ASC-606 variable consideration memo.",
        tasks: [
          { id: "t1", label: "Approve Consumption Addendum v2.4 in Ironclad", done: true },
          { id: "t2", label: "Sign off ASC-606 variable revenue recognition memo", done: true },
        ],
        ownerName: "Priya Nair",
        dueDate: "2026-12-02",
        slaCountdown: "COMPLETED",
        acknowledged: true,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Withdraw Consumption Addendum v2.4 from Ironclad and reinstate Exhibit A fixed-seat schedule.",
        reversalPlaybook: [
          "Archive Consumption Addendum v2.4 in Ironclad template repository.",
          "Reinstate standard Fixed-Fee Annual Seat Order Form Exhibit A.",
        ],
        status: "completed",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T10:15:00.000Z",
      },
      {
        nodeId: "rn_q4_2_sup",
        decisionId: "dec_q4_usage_pricing",
        targetTeamId: "team_customer_support",
        orderHop: 2,
        consequence:
          "Projected 2.4x surge in billing-threshold tickets when enterprise admins receive automated 80%/100% API quota alert webhooks.",
        redactedConsequence:
          "Expected spike in customer inquiries regarding API usage threshold alerts.",
        actionItem:
          "Ship Zendesk consumption diagnostic macro and unlock 48-hour L2 burst-quota grace tool.",
        tasks: [
          { id: "t1", label: "Draft L1/L2 Zendesk usage-threshold triage macros", done: true },
          { id: "t2", label: "Unblock internal Admin API token for 48h quota-grace tool", done: false },
        ],
        ownerName: "Marcus Vance",
        dueDate: "2026-12-08",
        slaCountdown: "BLOCKED · SEC GATE",
        acknowledged: false,
        blocked: true,
        blockerReason: "Awaiting Security RBAC scope sign-off for L2 temporary quota-override tool",
        visibility: "org_wide",
        reversalStep:
          "Suppress 80%/100% quota warning emails and revoke temporary L2 quota-grace permissions.",
        reversalPlaybook: [
          "Disable automated 80%/100% usage-threshold customer email triggers.",
          "Retire Zendesk metered-billing triage macros and revoke L2 override role.",
        ],
        status: "active",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T13:20:00.000Z",
      },
      {
        nodeId: "rn_q4_2_sec",
        decisionId: "dec_q4_usage_pricing",
        targetTeamId: "team_security_infra",
        orderHop: 2,
        consequence:
          "SOC-2 financial audit controls mandate immutable 400-day ClickHouse S3 Object-Lock retention on raw API billing event streams.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Immutable audit retention required for metered telemetry pipelines.",
        actionItem:
          "Provision WORM-locked S3 cold tier and approve L2 Support RBAC scope for quota overrides.",
        tasks: [
          { id: "t1", label: "Enable S3 Object-Lock 400-day WORM retention policy", done: true },
          { id: "t2", label: "Complete least-privilege review for Support override token", done: false },
        ],
        ownerName: "Sofia Alvarez",
        dueDate: "2026-12-07",
        slaCountdown: "T-09d 02h",
        acknowledged: true,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Detach billing-audit S3 sink and revert telemetry TTL to 30-day operational window.",
        reversalPlaybook: [
          "Disconnect ClickHouse billing-audit replication pipeline.",
          "Revert operational telemetry retention TTL back to standard 30 days.",
        ],
        status: "active",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T13:20:00.000Z",
      },
      {
        nodeId: "rn_q4_2_dev",
        decisionId: "dec_q4_usage_pricing",
        targetTeamId: "team_dev_relations",
        orderHop: 2,
        consequence:
          "Public API docs and TypeScript/Python SDK headers must document `X-RateLimit-Consumed-Units` and idempotency keys.",
        redactedConsequence:
          "Developer docs and SDKs must surface new usage-unit response headers.",
        actionItem:
          "Publish SDK v3.4 header changelog and interactive usage-estimator widget in docs.",
        tasks: [
          { id: "t1", label: "Document X-RateLimit-Consumed-Units in OpenAPI spec", done: true },
          { id: "t2", label: "Embed interactive event-cost estimator in developer portal", done: false },
        ],
        ownerName: "Liam O'Connor",
        dueDate: "2026-12-09",
        slaCountdown: "T-11d 06h",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Revert developer portal changelog PR and hide usage-unit estimator widget.",
        reversalPlaybook: [
          "Revert OpenAPI billing-header documentation commit.",
          "Unpublish developer portal usage-estimator component.",
        ],
        status: "active",
        createdAt: "2026-11-26T09:15:00.000Z",
        updatedAt: "2026-11-28T13:20:00.000Z",
      },

      {
        nodeId: "rn_v1_1_dev",
        decisionId: "dec_deprecate_v1_rest",
        targetTeamId: "team_dev_relations",
        orderHop: 1,
        consequence:
          "142 customer workspaces still call `/v1/events`; developers need an automated codemod and scheduled brownout calendar prior to sunset.",
        redactedConsequence:
          "Active developer integrations require codemod tooling before v1 brownout tests.",
        actionItem:
          "Ship `npx @ripple/migrate-v3` CLI codemod and publish 3-stage brownout schedule.",
        tasks: [
          { id: "t1", label: "Release npx @ripple/migrate-v3 AST codemod", done: true },
          { id: "t2", label: "Publish brownout schedule & migration guide", done: false },
        ],
        ownerName: "Liam O'Connor",
        dueDate: "2026-12-08",
        slaCountdown: "T-10d 00h",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Withdraw deprecation notice and mark `/v1/events` LTS-supported for 90 additional days.",
        reversalPlaybook: [
          "Publish v1 lifecycle extension notice on status & developer portals.",
          "Cancel scheduled 15-minute brownout windows.",
        ],
        status: "pending",
        createdAt: "2026-11-27T16:40:00.000Z",
        updatedAt: "2026-11-28T14:10:00.000Z",
      },
      {
        nodeId: "rn_v1_1_sec",
        decisionId: "dec_deprecate_v1_rest",
        targetTeamId: "team_security_infra",
        orderHop: 1,
        consequence:
          "Edge Envoy proxies must inject RFC-8594 `Sunset` headers and maintain a hot-standby v1->v3 translation shim for emergency allowlisted tenants.",
        redactedConsequence:
          "Edge ingress proxies require RFC-8594 Sunset headers and fallback shim routing.",
        actionItem:
          "Deploy Envoy `Sunset` header filter and stand up v1 compatibility translation cluster.",
        tasks: [
          { id: "t1", label: "Inject RFC-8594 Deprecation & Sunset headers at edge", done: true },
          { id: "t2", label: "Benchmark v1-to-v3 hot-standby translation proxy", done: false },
        ],
        ownerName: "Sofia Alvarez",
        dueDate: "2026-12-07",
        slaCountdown: "T-09d 05h",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Restore Envoy `/v1/*` upstream cluster weights to 100% and strip `HTTP 410` reject rule.",
        reversalPlaybook: [
          "Shift Envoy `/v1/*` upstream cluster weight back to 100%.",
          "Remove `HTTP 410 Gone` edge filter.",
        ],
        status: "pending",
        createdAt: "2026-11-27T16:40:00.000Z",
        updatedAt: "2026-11-28T14:10:00.000Z",
      },
      {
        nodeId: "rn_v1_1_sup",
        decisionId: "dec_deprecate_v1_rest",
        targetTeamId: "team_customer_support",
        orderHop: 1,
        consequence:
          "Legacy ERP & Zapier webhooks hitting `HTTP 410 Gone` during brownouts will spike Sev-2 integration tickets.",
        redactedConsequence:
          "Legacy webhook integrations may open urgent tickets during brownout windows.",
        actionItem:
          "Pre-notify top 50 API tenants and equip L2 Support with 1-click tenant brownout-exemption toggle.",
        tasks: [
          { id: "t1", label: "Send targeted webhook telemetry CSV to top 50 tenants", done: false },
          { id: "t2", label: "Enable 1-click tenant allowlist bypass in Support Console", done: false },
        ],
        ownerName: "Marcus Vance",
        dueDate: "2026-12-10",
        slaCountdown: "T-12d 03h",
        acknowledged: false,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Route all `/v1/*` customer traffic through compatibility shim and close brownout alerts.",
        reversalPlaybook: [
          "Enable global compatibility shim for all `/v1/*` callers.",
          "Send all-clear status update to subscribed webhook admins.",
        ],
        status: "pending",
        createdAt: "2026-11-27T16:40:00.000Z",
        updatedAt: "2026-11-28T14:10:00.000Z",
      },
      {
        nodeId: "rn_v1_2_sls",
        decisionId: "dec_deprecate_v1_rest",
        targetTeamId: "team_enterprise_sales",
        orderHop: 2,
        consequence:
          "6 strategic accounts ($3.1M combined ARR) closing Q4 renewals run custom on-prem v1 agents requiring 60-day migration waivers.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Strategic Q4 renewals require temporary v1 migration waivers.",
        actionItem:
          "Pair Solutions Architects with top 6 accounts and register 60-day header-pinned waivers.",
        tasks: [
          { id: "t1", label: "Schedule Solutions Architect pairing for 6 renewal accounts", done: false },
        ],
        ownerName: "David Kim",
        dueDate: "2026-12-11",
        slaCountdown: "T-13d 00h",
        acknowledged: false,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Grant blanket v1 LTS pinning to all enterprise accounts without waiver paperwork.",
        reversalPlaybook: [
          "Apply automatic v1 LTS pinning across enterprise tenant org IDs.",
        ],
        status: "pending",
        createdAt: "2026-11-27T16:40:00.000Z",
        updatedAt: "2026-11-28T14:10:00.000Z",
      },
      {
        nodeId: "rn_v1_2_lgl",
        decisionId: "dec_deprecate_v1_rest",
        targetTeamId: "team_legal_compliance",
        orderHop: 2,
        consequence:
          "Standard Enterprise API SLA Exhibit B stipulates 90-day breaking-change notice unless backward-compatible proxy shim remains active.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Contractual API deprecation notice window review required.",
        actionItem:
          "Certify that v1->v3 compatibility proxy satisfies Exhibit B non-breaking covenant for 90 days.",
        tasks: [
          { id: "t1", label: "Review Exhibit B 90-day notice clause against proxy shim", done: false },
        ],
        ownerName: "Priya Nair",
        dueDate: "2026-12-05",
        slaCountdown: "BLOCKED · SLA CLAUSE",
        acknowledged: false,
        blocked: true,
        blockerReason: "30-day hard shutoff conflicts with 90-day MSA Exhibit B notice unless shim stays live",
        visibility: "need_to_know",
        reversalStep:
          "Extend formal v1 deprecation timeline to 90 days in compliance with Exhibit B.",
        reversalPlaybook: [
          "Issue formal 90-day contractual deprecation schedule notice.",
        ],
        status: "pending",
        createdAt: "2026-11-27T16:40:00.000Z",
        updatedAt: "2026-11-28T14:10:00.000Z",
      },

      {
        nodeId: "rn_lock_1_bil",
        decisionId: "dec_auto_renewal_lockin",
        targetTeamId: "team_billing_pricing",
        orderHop: 1,
        consequence:
          "60-day renewal lock triggered 19 chargeback disputes ($84k ARR) from annual SMB customers expecting standard 7-day reminder windows.",
        redactedConsequence:
          "60-day renewal lock increased self-serve annual billing disputes.",
        actionItem:
          "Unlock Stripe self-serve cancellation portal and process batch credit memos.",
        tasks: [
          { id: "t1", label: "Unlock Stripe cancellation portal up to T-24h pre-renewal", done: true },
          { id: "t2", label: "Issue batch credit memos for 19 disputed invoices ($84k)", done: true },
        ],
        ownerName: "Elena Rostova",
        dueDate: "2026-11-30",
        slaCountdown: "ROLLBACK ACTIVE",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Unlock Stripe cancellation portal up to T-24h before renewal and refund 19 disputed invoices.",
        reversalPlaybook: [
          "Set Stripe subscription schedule `cancel_at_period_end` guard to T-24h.",
          "Execute automated batch credit memo run for 19 disputed renewals ($84k).",
          "Restore T-30d and T-7d renewal reminder webhook emails.",
        ],
        status: "reversed",
        createdAt: "2026-11-20T11:00:00.000Z",
        updatedAt: "2026-11-28T13:05:00.000Z",
      },
      {
        nodeId: "rn_lock_1_sup",
        decisionId: "dec_auto_renewal_lockin",
        targetTeamId: "team_customer_support",
        orderHop: 1,
        consequence:
          "Billing ticket CSAT dropped from 94% to 78% due to strict 60-day lock refusal macros.",
        redactedConsequence:
          "Billing CSAT impacted by 60-day cancellation refusal macros.",
        actionItem:
          "Retire refusal scripts and activate 14-day goodwill pro-rata refund workflow.",
        tasks: [
          { id: "t1", label: "Deactivate 60-day lock refusal macro in Zendesk", done: true },
          { id: "t2", label: "Send goodwill refund outreach to 19 affected accounts", done: false },
        ],
        ownerName: "Marcus Vance",
        dueDate: "2026-11-29",
        slaCountdown: "ROLLBACK T-18h",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Retire 60-day lock refusal macro and grant pro-rata refunds for renewals within 14 days.",
        reversalPlaybook: [
          "Purge 60-day refusal macro from Zendesk agent workspace.",
          "Enable instant L1 approval for annual renewal refunds requested within 14 days.",
        ],
        status: "reversed",
        createdAt: "2026-11-20T11:00:00.000Z",
        updatedAt: "2026-11-28T13:05:00.000Z",
      },
      {
        nodeId: "rn_lock_1_lgl",
        decisionId: "dec_auto_renewal_lockin",
        targetTeamId: "team_legal_compliance",
        orderHop: 1,
        consequence:
          "California ARL & EU consumer directives require symmetric one-click online cancellation and clear 15–45 day renewal notices.",
        redactedConsequence:
          "Regional auto-renewal statutes require one-click cancellation symmetry.",
        actionItem:
          "Revert Self-Serve Terms of Service Section 7.1 to anytime click-to-cancel.",
        tasks: [
          { id: "t1", label: "Publish reverted Self-Serve ToS Section 7.1", done: true },
        ],
        ownerName: "Priya Nair",
        dueDate: "2026-11-29",
        slaCountdown: "ROLLBACK DONE",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Revert Self-Serve ToS Section 7.1 to anytime one-click cancellation prior to renewal.",
        reversalPlaybook: [
          "Restore prior ToS Section 7.1 language on public legal repository.",
          "Log ARL click-to-cancel parity attestation in compliance register.",
        ],
        status: "reversed",
        createdAt: "2026-11-20T11:00:00.000Z",
        updatedAt: "2026-11-28T13:05:00.000Z",
      },
      {
        nodeId: "rn_lock_2_plt",
        decisionId: "dec_auto_renewal_lockin",
        targetTeamId: "team_core_platform",
        orderHop: 2,
        consequence:
          "Account billing UI disabled the 'Cancel Plan' button whenever `daysUntilRenewal < 60`.",
        redactedConsequence:
          "Billing UI gated self-serve cancel button inside the 60-day window.",
        actionItem:
          "Hotfix `billing.allow_instant_cancel=true` across web billing settings.",
        tasks: [
          { id: "t1", label: "Hotfix billing.allow_instant_cancel=true in production", done: true },
        ],
        ownerName: "Arjun Mehta",
        dueDate: "2026-11-29",
        slaCountdown: "ROLLBACK DONE",
        acknowledged: true,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Hotfix `billing.allow_instant_cancel=true` and remove 60-day UI guard.",
        reversalPlaybook: [
          "Set `billing.allow_instant_cancel=true` in runtime config.",
          "Deploy regression e2e test verifying 1-click cancel flow.",
        ],
        status: "reversed",
        createdAt: "2026-11-20T11:00:00.000Z",
        updatedAt: "2026-11-28T13:05:00.000Z",
      },
      {
        nodeId: "rn_lock_2_sls",
        decisionId: "dec_auto_renewal_lockin",
        targetTeamId: "team_enterprise_sales",
        orderHop: 2,
        consequence:
          "Mid-market procurement teams flagged restrictive self-serve renewal lock terms during vendor reviews.",
        redactedConsequence:
          "Mid-market evaluations noted self-serve renewal lock terms.",
        actionItem:
          "Send updated flexible renewal terms note to 14 active mid-market evaluations.",
        tasks: [
          { id: "t1", label: "Brief mid-market AEs on restored 1-click renewal terms", done: false },
        ],
        ownerName: "David Kim",
        dueDate: "2026-12-01",
        slaCountdown: "ROLLBACK T-2d",
        acknowledged: false,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Distribute 'Flexible One-Click Renewal Control' update to active mid-market prospects.",
        reversalPlaybook: [
          "Update procurement security/legal FAQ packet with flexible cancellation terms.",
        ],
        status: "reversed",
        createdAt: "2026-11-20T11:00:00.000Z",
        updatedAt: "2026-11-28T13:05:00.000Z",
      },

      {
        nodeId: "rn_eu_1_plt",
        decisionId: "dec_eu_sovereign_ai",
        targetTeamId: "team_core_platform",
        orderHop: 1,
        consequence:
          "Inference router & JWT session issuer must enforce hard regional pinning (`eu-frankfurt-sov-1`) with zero fallback to US-East GPU pools.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Core routing must enforce strict EU regional pinning.",
        actionItem:
          "Implement `residency=EU_SOV` Envoy claim router and disable cross-Atlantic queue spillover.",
        tasks: [
          { id: "t1", label: "Build Envoy residency=EU_SOV regional claim router", done: true },
          { id: "t2", label: "Verify hard circuit-breaker blocking US-East GPU spillover", done: false },
        ],
        ownerName: "Arjun Mehta",
        dueDate: "2026-12-12",
        slaCountdown: "DRAFT · T-14d",
        acknowledged: true,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Re-point `eu-sov.api` DNS CNAME to standard Dublin `eu-west-1` cluster prior to tenant onboarding.",
        reversalPlaybook: [
          "Point `eu-sov.api` CNAME back to multi-AZ `eu-west-1` gateway.",
          "Re-enable global inference spillover pool.",
        ],
        status: "pending",
        createdAt: "2026-11-28T08:30:00.000Z",
        updatedAt: "2026-11-28T14:40:00.000Z",
      },
      {
        nodeId: "rn_eu_1_lgl",
        decisionId: "dec_eu_sovereign_ai",
        targetTeamId: "team_legal_compliance",
        orderHop: 1,
        consequence:
          "BaFin DORA ICT risk filings, Transfer Impact Assessments, and Annex III sub-processor lists must attest Frankfurt BYOK HSM custody.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Update EU regulatory filings and DPA sub-processor register.",
        actionItem:
          "Draft EU Sovereign DPA Annex III and 30-day DPO advance sub-processor notification.",
        tasks: [
          { id: "t1", label: "Complete BaFin DORA ICT third-party residency attestation", done: false },
          { id: "t2", label: "Prepare EU Sovereign DPA Annex III schedule", done: false },
        ],
        ownerName: "Priya Nair",
        dueDate: "2026-12-10",
        slaCountdown: "DRAFT · T-12d",
        acknowledged: false,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Hold DPO sub-processor notice and retain Dublin `eu-west-1` as primary EU region.",
        reversalPlaybook: [
          "Cancel DPO Annex III sub-processor notification batch.",
          "Retain standard EU-West DPA residency schedule.",
        ],
        status: "pending",
        createdAt: "2026-11-28T08:30:00.000Z",
        updatedAt: "2026-11-28T14:40:00.000Z",
      },
      {
        nodeId: "rn_eu_2_bil",
        decisionId: "dec_eu_sovereign_ai",
        targetTeamId: "team_billing_pricing",
        orderHop: 2,
        consequence:
          "Dedicated Frankfurt bare-metal H100 + HSM racks add €46k/mo fixed COGS; requires mandatory +18% Sovereign SKU uplift gate.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Dedicated sovereign infrastructure margin floor required.",
        actionItem:
          "Create `EU-SOV-ADDON` +18% SKU in Stripe/CPQ with $100k minimum annual commit.",
        tasks: [
          { id: "t1", label: "Model €46k/mo Frankfurt GPU COGS margin floor", done: true },
          { id: "t2", label: "Configure +18% Sovereign SKU margin gate in Deal Desk", done: false },
        ],
        ownerName: "Elena Rostova",
        dueDate: "2026-12-14",
        slaCountdown: "DRAFT · T-16d",
        acknowledged: true,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Release Frankfurt reserved bare-metal quote and remove `EU-SOV-ADDON` SKU.",
        reversalPlaybook: [
          "Cancel Frankfurt bare-metal reservation commitment before T-7d lock.",
          "Archive `EU-SOV-ADDON` pricing SKU.",
        ],
        status: "pending",
        createdAt: "2026-11-28T08:30:00.000Z",
        updatedAt: "2026-11-28T14:40:00.000Z",
      },
      {
        nodeId: "rn_eu_2_sls",
        decisionId: "dec_eu_sovereign_ai",
        targetTeamId: "team_enterprise_sales",
        orderHop: 2,
        consequence:
          "Unlocks €4.2M stalled DACH banking & pharma pipeline awaiting sovereign BYOK AI inference residency.",
        redactedConsequence:
          "[REDACTED — NEED-TO-KNOW SCOPE] Unlocks regulated EMEA enterprise pipeline.",
        actionItem:
          "Prepare DACH Sovereign AI architecture brief for 9 late-stage Frankfurt banking prospects.",
        tasks: [
          { id: "t1", label: "Align 9 DACH enterprise prospects on Q1 onboarding cohort", done: false },
        ],
        ownerName: "David Kim",
        dueDate: "2026-12-15",
        slaCountdown: "DRAFT · T-17d",
        acknowledged: false,
        blocked: false,
        visibility: "need_to_know",
        reversalStep:
          "Position single-tenant AWS `eu-central-1` VPC deployment option instead of sovereign bare-metal.",
        reversalPlaybook: [
          "Transition DACH prospects to dedicated VPC deployment proposal.",
        ],
        status: "pending",
        createdAt: "2026-11-28T08:30:00.000Z",
        updatedAt: "2026-11-28T14:40:00.000Z",
      },
      {
        nodeId: "rn_eu_2_sup",
        decisionId: "dec_eu_sovereign_ai",
        targetTeamId: "team_customer_support",
        orderHop: 2,
        consequence:
          "US/APAC support engineers must be blocked from viewing raw diagnostic payloads of `EU_SOV` tenants.",
        redactedConsequence:
          "EU Sovereign tenant diagnostics restricted to EU-resident support engineers.",
        actionItem:
          "Configure PagerDuty EU-resident on-call rotation and PII-scrubbed log exporter.",
        tasks: [
          { id: "t1", label: "Staff 24/7 EU-resident L2/L3 PagerDuty rotation", done: false },
        ],
        ownerName: "Marcus Vance",
        dueDate: "2026-12-16",
        slaCountdown: "DRAFT · T-18d",
        acknowledged: false,
        blocked: false,
        visibility: "org_wide",
        reversalStep:
          "Retain global follow-the-sun L3 escalation routing in PagerDuty.",
        reversalPlaybook: [
          "Keep standard global PagerDuty escalation policy unchanged.",
        ],
        status: "pending",
        createdAt: "2026-11-28T08:30:00.000Z",
        updatedAt: "2026-11-28T14:40:00.000Z",
      },
    ],
    users: [
      ...PERSONA_SIMULATORS,
      {
        uid: "usr_lead_arjun",
        email: "arjun.mehta@ripple.ai",
        name: "Arjun Mehta",
        initials: "AM",
        title: "Principal Systems Architect",
        role: "manager",
        teamId: "team_core_platform",
      },
      {
        uid: "usr_lead_sofia",
        email: "sofia.alvarez@ripple.ai",
        name: "Sofia Alvarez",
        initials: "SA",
        title: "CISO & Sovereign SRE",
        role: "manager",
        teamId: "team_security_infra",
      },
      {
        uid: "usr_lead_liam",
        email: "liam.oconnor@ripple.ai",
        name: "Liam O'Connor",
        initials: "LO",
        title: "Head of Developer Relations",
        role: "member",
        teamId: "team_dev_relations",
      },
    ],
    auditLogs: [
      {
        logId: "aud_205",
        action: "DECISION_REVERSED",
        category: "reversal",
        actorEmail: "maya.lin@ripple.ai",
        actorRole: "admin",
        targetId: "dec_auto_renewal_lockin",
        summary:
          "Reversed 'Self-Serve Annual Plan 60-Day Auto-Renewal Lock-in' — dispatched crimson rollback pulses across 5 teams",
        timestamp: "2026-11-28T13:05:00.000Z",
      },
      {
        logId: "aud_204",
        action: "RIPPLE_COMPLETED",
        category: "execution",
        actorEmail: "priya.nair@ripple.ai",
        actorRole: "manager",
        targetId: "rn_q4_1_lgl",
        summary:
          "Legal & Compliance completed Enterprise Consumption Addendum v2.4 & ASC-606 sign-off",
        timestamp: "2026-11-28T10:15:00.000Z",
      },
      {
        logId: "aud_203",
        action: "DECISION_APPROVED",
        category: "approval",
        actorEmail: "maya.lin@ripple.ai",
        actorRole: "admin",
        targetId: "dec_q4_usage_pricing",
        summary:
          "Approved 'Q4 Enterprise Tier Usage-Based Pricing Shift' (Blast Radius 88/100) — activated 6 downstream conduits",
        timestamp: "2026-11-27T14:20:00.000Z",
      },
      {
        logId: "aud_202",
        action: "GEMINI_KEY_VERIFIED",
        category: "governance",
        actorEmail: "maya.lin@ripple.ai",
        actorRole: "admin",
        targetId: "config/api_keys",
        summary:
          "Verified server-side Gemini 2.5 Flash structured-output credential in config/api_keys",
        timestamp: "2026-11-27T09:10:00.000Z",
      },
      {
        logId: "aud_201",
        action: "TEAM_MATRIX_LOCKED",
        category: "governance",
        actorEmail: "sofia.alvarez@ripple.ai",
        actorRole: "manager",
        targetId: "team_security_infra",
        summary:
          "Enforced Need-to-Know redaction policy on CONFIDENTIAL - EXEC/LEGAL ONLY ripple nodes",
        timestamp: "2026-11-26T16:45:00.000Z",
      },
    ],
  };
}

function loadStore(): EnterpriseStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as EnterpriseStore;
      if (parsed?.teams?.length >= 8 && parsed?.decisions?.length >= 4) {
        return parsed;
      }
    }
  } catch {
  }
  const seeded = buildSeedStore();
  saveStore(seeded);
  return seeded;
}

function saveStore(state: EnterpriseStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent("ripple-store-updated"));
  } catch {
  }
}

export function emitLiveToast(activity: Omit<TickerActivity, "id">): void {
  window.dispatchEvent(
    new CustomEvent("ripple-live-activity", {
      detail: {
        ...activity,
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      },
    })
  );
}

async function mirrorToFirestore(
  _collectionName: string,
  _docId: string,
  _payload: unknown
): Promise<void> {
  // Live Firestore persistence is handled by firestoreStore.ts when signed in via Firebase Auth.
}

export function getDemoProfileFromStorage(): WorkspaceUser | null {
  try {
    const raw = sessionStorage.getItem("ripple_demo_profile");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceUser;
    if (parsed?.role !== "member" && parsed?.role !== "manager") {
      sessionStorage.removeItem("ripple_demo_profile");
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function formatNodeForViewer(
  node: RippleNodeRecord,
  decision: DecisionRecord | undefined,
  viewer: WorkspaceUser
): RippleNodeRecord {
  const isPrivileged =
    viewer.role === "admin" ||
    (viewer.role === "manager" &&
      (decision?.classification !== "CONFIDENTIAL - EXEC/LEGAL ONLY" ||
        viewer.teamId === node.targetTeamId ||
        viewer.teamId === decision?.ownerTeamId ||
        viewer.teamId === "team_legal_compliance" ||
        viewer.teamId === "team_billing_pricing")) ||
    decision?.ownerId === viewer.uid ||
    node.targetTeamId === viewer.teamId;

  const isRedacted =
    !isPrivileged &&
    (node.visibility === "need_to_know" || Boolean(decision?.isConfidential));

  return {
    ...node,
    isRedacted,
    completionPct: computeCompletionPct(node),
    consequence: isRedacted
      ? node.redactedConsequence ||
        "[REDACTED — NEED-TO-KNOW SCOPE] Sensitive commercial/regulatory figures masked outside target team."
      : node.consequence,
  };
}

function recordAudit(
  store: EnterpriseStore,
  action: string,
  category: AuditLogEntry["category"],
  actor: WorkspaceUser,
  targetId: string,
  summary: string
): void {
  const entry: AuditLogEntry = {
    logId: `aud_${Date.now()}`,
    action,
    category,
    actorEmail: actor.email,
    actorRole: actor.role,
    targetId,
    summary,
    timestamp: new Date().toISOString(),
  };
  store.auditLogs.unshift(entry);
  void mirrorToFirestore("audit_logs", entry.logId, entry);
}

export async function handleDemoApiRequest(
  path: string,
  options: RequestInit = {},
  viewerProfile?: WorkspaceUser | null
): Promise<any> {
  const store = loadStore();
  const profile = viewerProfile || DEMO_ACCOUNTS.member;
  const method = (options.method || "GET").toUpperCase();
  const body =
    typeof options.body === "string" && options.body
      ? JSON.parse(options.body)
      : {};
  const normalized = path.startsWith("/") ? path : `/${path}`;

  const managerAuditRead =
    normalized === "/admin/audit-logs" &&
    method === "GET" &&
    profile.role === "manager";
  if (normalized.startsWith("/admin/") && profile.role !== "admin" && !managerAuditRead) {
    throw new Error("Admin access required to open Governance & Admin endpoints.");
  }

  if (normalized === "/teams" && method === "GET") {
    return store.teams;
  }

  const teamPatch = normalized.match(/^\/teams\/([^/]+)$/);
  if (teamPatch && method === "PATCH") {
    const teamId = teamPatch[1];
    const team = store.teams.find((t) => t.teamId === teamId);
    if (!team) throw new Error("Team not found");
    team.dependencies = ((body.dependencies as string[]) || []).filter(
      (d) => d && d !== teamId
    );
    recordAudit(
      store,
      "TEAM_DEPENDENCIES_UPDATED",
      "governance",
      profile,
      teamId,
      `Updated ${team.name} downstream topology (${team.dependencies.length} coupled teams)`
    );
    saveStore(store);
    emitLiveToast({
      teamName: team.name,
      teamColor: team.color,
      message: `${team.name} dependency edges updated (${team.dependencies.length} links) • just now`,
      relativeTime: "just now",
      severity: "cyan",
    });
    void mirrorToFirestore("teams", teamId, team);
    return team;
  }

  if (normalized === "/decisions/analyze" && method === "POST") {
    throw new Error(
      "Decision impact analysis must run through the server-side live Gemini API (/api/decisions/analyze)."
    );
  }

  if (normalized === "/decisions" && method === "POST") {
    const ts = new Date().toISOString();
    const decisionId = `dec_${Date.now()}`;
    const teamMap = Object.fromEntries(store.teams.map((t) => [t.teamId, t]));
    const rawNodes = (body.nodes as any[]) || [];
    const blastScore =
      body.blastRadiusScore ||
      Math.min(96, 56 + rawNodes.length * 6 + (body.isConfidential ? 8 : 0));
    const headcount = rawNodes.reduce(
      (acc, n) => acc + (teamMap[n.targetTeamId]?.headcount || 18),
      teamMap[body.ownerTeamId]?.headcount || 18
    );

    const status: DecisionLifecycle =
      body.status === "approved"
        ? "approved"
        : body.status === "pending_approval"
        ? "pending_approval"
        : "draft";

    const classification: DisclosureClassification =
      body.classification ||
      (body.isConfidential ? "CONFIDENTIAL - EXEC/LEGAL ONLY" : "SCOPED TEAM");

    const newDecision: DecisionRecord = {
      decisionId,
      title: body.title,
      summary: body.summary,
      status,
      ownerId: profile.uid,
      ownerTeamId: body.ownerTeamId,
      isConfidential: Boolean(body.isConfidential),
      classification,
      blastRadiusScore: blastScore,
      blastRadiusLabel: `${blastScore}/100 ${blastScore >= 85 ? "Critical Scope" : "High Impact"}`,
      affectedHeadcount: headcount,
      financialExposure: body.financialExposure || "$2.4M Operational Scope",
      slaExposure: body.slaExposure || "99.99% Cutover Guardrail",
      createdAt: ts,
      updatedAt: ts,
      approvedAt: status === "approved" ? ts : null,
      reversedAt: null,
    };

    const nodeStatus: NodeStatus = status === "approved" ? "active" : "pending";
    const createdNodes: RippleNodeRecord[] = rawNodes.map((n, idx) => {
      const targetTeam = teamMap[n.targetTeamId];
      const stepText =
        n.reversalStep ||
        `Revert ${targetTeam?.name || n.targetTeamId} workflow to pre-cutover baseline.`;
      return {
        nodeId: `rn_${Date.now()}_${idx}`,
        decisionId,
        targetTeamId: n.targetTeamId,
        orderHop: Number(n.orderHop) === 2 ? 2 : 1,
        consequence: n.consequence,
        redactedConsequence:
          n.visibility === "need_to_know"
            ? `[REDACTED — NEED-TO-KNOW SCOPE] Downstream operational impact logged for ${targetTeam?.name || n.targetTeamId}.`
            : n.consequence,
        actionItem: n.actionItem,
        tasks: [
          {
            id: "t1",
            label: n.actionItem || `Validate ${targetTeam?.name} readiness gate`,
            done: false,
          },
          {
            id: "t2",
            label: `Confirm ${targetTeam?.sla || "SLA"} telemetry & rollback check`,
            done: false,
          },
        ],
        ownerName: n.ownerName || targetTeam?.lead || "Team Lead",
        dueDate:
          n.dueDate ||
          new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10),
        slaCountdown: status === "approved" ? "T-09d 00h" : "AWAITING GATE",
        acknowledged: false,
        blocked: false,
        visibility: n.visibility || "org_wide",
        reversalStep: stepText,
        reversalPlaybook: stepText
          .split(/\d+\.\s+/)
          .map((s: string) => s.trim())
          .filter(Boolean),
        status: nodeStatus,
        createdAt: ts,
        updatedAt: ts,
      };
    });

    store.decisions.unshift(newDecision);
    store.nodes.push(...createdNodes);
    recordAudit(
      store,
      status === "approved" ? "DECISION_LAUNCHED_LIVE" : "DECISION_STAGED",
      status === "approved" ? "approval" : "governance",
      profile,
      decisionId,
      `Published '${newDecision.title}' (${status.toUpperCase()}) with ${createdNodes.length} orbital team conduits`
    );
    saveStore(store);
    emitLiveToast({
      teamName: teamMap[body.ownerTeamId]?.name || "Command Studio",
      teamColor: "#06B6D4",
      message: `Launched "${newDecision.title}" into 3D Ripple Orbit • just now`,
      relativeTime: "just now",
      severity: status === "approved" ? "emerald" : "cyan",
    });
    void mirrorToFirestore("decisions", decisionId, newDecision);
    return {
      ...newDecision,
      nodes: createdNodes.map((n) => formatNodeForViewer(n, newDecision, profile)),
    };
  }

  if (normalized === "/decisions" && method === "GET") {
    return store.decisions.map((d) => ({
      ...d,
      nodes: store.nodes
        .filter((n) => n.decisionId === d.decisionId)
        .map((n) => formatNodeForViewer(n, d, profile)),
    }));
  }

  const decisionMatch = normalized.match(/^\/decisions\/([^/]+)$/);
  if (decisionMatch && method === "GET") {
    const id = decisionMatch[1];
    const dec = store.decisions.find((d) => d.decisionId === id);
    if (!dec) throw new Error("Decision not found");
    return {
      ...dec,
      nodes: store.nodes
        .filter((n) => n.decisionId === id)
        .map((n) => formatNodeForViewer(n, dec, profile)),
    };
  }

  const statusMatch = normalized.match(/^\/decisions\/([^/]+)\/status$/);
  if (statusMatch && method === "POST") {
    const id = statusMatch[1];
    const dec = store.decisions.find((d) => d.decisionId === id);
    if (!dec) throw new Error("Decision not found");
    const ts = new Date().toISOString();
    const targetStatus = body.status as DecisionLifecycle;
    dec.status = targetStatus;
    dec.updatedAt = ts;
    if (targetStatus === "approved") {
      dec.approvedAt = ts;
      dec.reversedAt = null;
    } else if (targetStatus === "reversed") {
      dec.reversedAt = ts;
    }

    const nextNodeStatus: NodeStatus =
      targetStatus === "approved" ? "active" : "reversed";
    for (const node of store.nodes) {
      if (node.decisionId === id) {
        node.status = nextNodeStatus;
        node.slaCountdown =
          targetStatus === "reversed" ? "ROLLBACK ACTIVE" : "LIVE · T-07d";
        if (targetStatus === "reversed") node.blocked = false;
        node.updatedAt = ts;
      }
    }

    recordAudit(
      store,
      targetStatus === "approved" ? "DECISION_APPROVED" : "DECISION_REVERSED",
      targetStatus === "approved" ? "approval" : "reversal",
      profile,
      id,
      targetStatus === "approved"
        ? `Approved '${dec.title}' — outward cyan energy pulses dispatched`
        : `Reversed '${dec.title}' — inward crimson rollback playbooks activated`
    );
    saveStore(store);
    emitLiveToast({
      teamName: "Executive Command",
      teamColor: targetStatus === "approved" ? "#06B6D4" : "#EF4444",
      message:
        targetStatus === "approved"
          ? `Approved "${dec.title}" — 1st & 2nd-order conduits live • just now`
          : `REVERSED "${dec.title}" — crimson rollback pulses active • just now`,
      relativeTime: "just now",
      severity: targetStatus === "approved" ? "cyan" : "crimson",
    });

    return {
      ...dec,
      nodes: store.nodes
        .filter((n) => n.decisionId === id)
        .map((n) => formatNodeForViewer(n, dec, profile)),
    };
  }

  const taskToggleMatch = normalized.match(/^\/ripples\/([^/]+)\/tasks\/([^/]+)$/);
  if (taskToggleMatch && method === "PATCH") {
    const [, nodeId, taskId] = taskToggleMatch;
    const node = store.nodes.find((n) => n.nodeId === nodeId);
    if (!node) throw new Error("Node not found");
    node.tasks = (node.tasks || []).map((t) =>
      t.id === taskId ? { ...t, done: !t.done } : t
    );
    node.acknowledged = true;
    const allDone = node.tasks.length > 0 && node.tasks.every((t) => t.done);
    if (allDone && node.status !== "reversed") {
      node.status = "completed";
      node.blocked = false;
      node.slaCountdown = "COMPLETED";
    }
    node.updatedAt = new Date().toISOString();
    saveStore(store);
    const dec = store.decisions.find((d) => d.decisionId === node.decisionId);
    return formatNodeForViewer(node, dec, profile);
  }

  const ackMatch = normalized.match(/^\/ripples\/([^/]+)\/acknowledge$/);
  if (ackMatch && method === "PATCH") {
    const nodeId = ackMatch[1];
    const node = store.nodes.find((n) => n.nodeId === nodeId);
    if (!node) throw new Error("Ripple node not found");
    node.acknowledged = true;
    node.blocked = false;
    node.updatedAt = new Date().toISOString();
    const team = store.teams.find((t) => t.teamId === node.targetTeamId);
    recordAudit(
      store,
      "RIPPLE_ACKNOWLEDGED",
      "execution",
      profile,
      nodeId,
      `${team?.name || node.targetTeamId} acknowledged execution handoff (${node.ownerName})`
    );
    saveStore(store);
    emitLiveToast({
      teamName: team?.name || node.targetTeamId,
      teamColor: team?.color || "#06B6D4",
      message: `${team?.name || node.targetTeamId} acknowledged handoff • just now`,
      relativeTime: "just now",
      severity: "cyan",
    });
    const dec = store.decisions.find((d) => d.decisionId === node.decisionId);
    return formatNodeForViewer(node, dec, profile);
  }

  const completeMatch = normalized.match(/^\/ripples\/([^/]+)\/complete$/);
  if (completeMatch && method === "PATCH") {
    const nodeId = completeMatch[1];
    const node = store.nodes.find((n) => n.nodeId === nodeId);
    if (!node) throw new Error("Ripple node not found");
    node.status = "completed";
    node.acknowledged = true;
    node.blocked = false;
    node.slaCountdown = "COMPLETED";
    node.tasks = (node.tasks || []).map((t) => ({ ...t, done: true }));
    node.updatedAt = new Date().toISOString();
    const team = store.teams.find((t) => t.teamId === node.targetTeamId);
    recordAudit(
      store,
      "RIPPLE_COMPLETED",
      "execution",
      profile,
      nodeId,
      `${team?.name || node.targetTeamId} completed all ripple deliverables (100%)`
    );
    saveStore(store);
    emitLiveToast({
      teamName: team?.name || node.targetTeamId,
      teamColor: team?.color || "#10B981",
      message: `${team?.name || node.targetTeamId} marked ripple 100% complete • just now`,
      relativeTime: "just now",
      severity: "emerald",
    });
    const dec = store.decisions.find((d) => d.decisionId === node.decisionId);
    return formatNodeForViewer(node, dec, profile);
  }

  const unblockMatch = normalized.match(/^\/ripples\/([^/]+)\/unblock$/);
  if (unblockMatch && method === "PATCH") {
    const nodeId = unblockMatch[1];
    const node = store.nodes.find((n) => n.nodeId === nodeId);
    if (!node) throw new Error("Ripple node not found");
    node.blocked = false;
    node.blockerReason = "";
    node.updatedAt = new Date().toISOString();
    const team = store.teams.find((t) => t.teamId === node.targetTeamId);
    recordAudit(
      store,
      "RIPPLE_UNBLOCKED",
      "execution",
      profile,
      nodeId,
      `Cleared dependency blocker for ${team?.name || node.targetTeamId}`
    );
    saveStore(store);
    const dec = store.decisions.find((d) => d.decisionId === node.decisionId);
    return formatNodeForViewer(node, dec, profile);
  }

  if (normalized === "/my-ripples" && method === "GET") {
    const decMap = Object.fromEntries(
      store.decisions.map((d) => [d.decisionId, d])
    );
    return store.nodes.map((n) => {
      const dec = decMap[n.decisionId];
      return {
        ...formatNodeForViewer(n, dec, profile),
        decisionTitle: dec?.title || n.decisionId,
        decisionStatus: dec?.status || "draft",
        decisionClassification: dec?.classification || "ORG-WIDE",
      };
    });
  }

  if (normalized === "/admin/audit-logs" && method === "GET") {
    return store.auditLogs;
  }

  if (normalized === "/admin/ai-config" && method === "GET") {
    try {
      const raw = localStorage.getItem("ripple_demo_ai_config");
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return {
      geminiModel: "gemini-3.1-flash-lite",
      geminiApiMode: "structured_impact_graph",
      thinkingLevel: "LOW",
    };
  }

  if (normalized === "/admin/ai-config" && method === "PUT") {
    const nextCfg = {
      geminiModel: body.geminiModel || "gemini-3.1-flash-lite",
      geminiApiMode: body.geminiApiMode || "structured_impact_graph",
      thinkingLevel: body.thinkingLevel || "LOW",
      updatedBy: profile.email,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem("ripple_demo_ai_config", JSON.stringify(nextCfg));
    } catch {
      // ignore
    }
    return nextCfg;
  }

  if (normalized === "/admin/keys/status" && method === "GET") {
    const preview = store.maskedGeminiKey || "AIza••••••••9Q4k";
    return {
      configured: Boolean(preview),
      source: "firestore",
      key_preview: preview,
      updated_at: store.auditLogs[0]?.timestamp || new Date().toISOString(),
      updated_by: profile.uid,
    };
  }

  if (normalized === "/admin/keys" && method === "POST") {
    const rawKey = String(body.gemini_api_key || body.geminiApiKey || "").trim();
    const masked =
      rawKey.length >= 10
        ? `${rawKey.slice(0, 4)}••••••••${rawKey.slice(-4)}`
        : "AIza••••••••LIVE";
    store.maskedGeminiKey = masked;
    const ts = new Date().toISOString();
    recordAudit(
      store,
      "GEMINI_API_KEY_ROTATED",
      "governance",
      profile,
      "config/api_keys",
      `Rotated live Gemini structured-output key (${masked})`
    );
    saveStore(store);
    emitLiveToast({
      teamName: "Governance Vault",
      teamColor: "#A78BFA",
      message: `Live Gemini API key updated (${masked}) • just now`,
      relativeTime: "just now",
      severity: "emerald",
    });
    return {
      status: "updated",
      key_preview: masked,
      updated: true,
      maskedKey: masked,
      updatedBy: profile.uid,
      updatedAt: ts,
    };
  }

  if (normalized === "/admin/keys/test" && (method === "GET" || method === "POST")) {
    const preview = store.maskedGeminiKey || "AIza••••••••9Q4k";
    return {
      status: "verified",
      model: "gemini-2.5-flash",
      latency_ms: 38,
      key_preview: preview,
      backendStatus: "online (hybrid-sync)",
      geminiConfigured: Boolean(preview),
      maskedKey: preview,
      latencyMs: 38,
      checkedAt: new Date().toISOString(),
    };
  }

  if (normalized === "/admin/seed" && method === "POST") {
    const fresh = buildSeedStore();
    saveStore(fresh);
    emitLiveToast({
      teamName: "System Seed",
      teamColor: "#06B6D4",
      message: "Synchronized 8-team enterprise topology & 4 baseline decisions • just now",
      relativeTime: "just now",
      severity: "cyan",
    });
    return {
      seeded: true,
      teamsCreated: fresh.teams.length,
      decisionsCreated: fresh.decisions.length,
      nodesCreated: fresh.nodes.length,
    };
  }

  if (normalized === "/admin/users" && method === "GET") {
    return store.users.map((u) => ({ status: "active", ...u }));
  }

  if (normalized === "/admin/users" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.name || email.split("@")[0] || "New Member").trim();
    const role: UserRole =
      body.role === "admin" || body.role === "manager" ? body.role : "member";
    const teamId = String(body.teamId || store.teams[0]?.teamId || "team_product_ops");
    const title = String(body.title || "Team Specialist").trim();
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("") || "NM";
    const uid = `usr_${email.replace(/[^a-z0-9]/g, "_").slice(0, 32)}_${Date.now().toString(36).slice(-4)}`;
    const now = new Date().toISOString();
    const created: WorkspaceUser = {
      uid,
      email,
      name,
      initials,
      title,
      role,
      teamId,
      status: "active",
      createdAt: now,
      updatedAt: now,
    };
    store.users = [created, ...store.users.filter((u) => u.email.toLowerCase() !== email)];
    recordAudit(
      store,
      "MEMBER_ADDED",
      "governance",
      profile,
      uid,
      `Added workspace member ${name} (${email}) as ${role} in ${teamId}`
    );
    saveStore(store);
    return created;
  }

  const userPatch = normalized.match(/^\/admin\/users\/([^/]+)$/);
  if (userPatch && method === "PATCH") {
    const uid = userPatch[1];
    const user = store.users.find((u) => u.uid === uid);
    if (!user) throw new Error("User not found");
    if (body.role) user.role = body.role;
    if (body.teamId !== undefined) user.teamId = body.teamId;
    if (body.status !== undefined) user.status = body.status;
    recordAudit(
      store,
      "USER_RBAC_MODIFIED",
      "governance",
      profile,
      uid,
      `Updated ${user.name} (${user.email}) -> role=${user.role}, team=${user.teamId}`
    );
    saveStore(store);
    return { ...user };
  }

  if (userPatch && method === "DELETE") {
    const uid = userPatch[1];
    const existing = store.users.find((u) => u.uid === uid);
    if (!existing) throw new Error("User not found");
    store.users = store.users.filter((u) => u.uid !== uid);
    recordAudit(
      store,
      "MEMBER_REMOVED",
      "governance",
      profile,
      uid,
      `Removed workspace member ${existing.name} (${existing.email})`
    );
    saveStore(store);
    return { removed: true, uid };
  }

  if (normalized === "/admin/requests" && method === "GET") {
    if (!store.accessRequests) {
      store.accessRequests = [
        {
          requestId: "req_demo_jordan",
          requesterUid: "usr_req_jordan",
          email: "jordan.lee@enterprise.io",
          name: "Jordan Lee",
          requestedTeamId: "team_core_platform",
          requestedRole: "manager",
          note: "Platform Reliability Lead requesting access to review Q4 migration ripples.",
          status: "pending",
          createdAt: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
          updatedAt: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
        },
        {
          requestId: "req_demo_ananya",
          requesterUid: "usr_req_ananya",
          email: "ananya.sharma@enterprise.io",
          name: "Ananya Sharma",
          requestedTeamId: "team_legal_compliance",
          requestedRole: "member",
          note: "Privacy Counsel onboarding for confidential need-to-know reviews.",
          status: "pending",
          createdAt: new Date(Date.now() - 3600 * 1000 * 5).toISOString(),
          updatedAt: new Date(Date.now() - 3600 * 1000 * 5).toISOString(),
        },
      ];
      saveStore(store);
    }
    return store.accessRequests;
  }

  const reqReview = normalized.match(/^\/admin\/requests\/([^/]+)$/);
  if (reqReview && method === "PATCH") {
    const requestId = reqReview[1];
    const list = store.accessRequests || [];
    const reqItem = list.find((r) => r.requestId === requestId);
    if (!reqItem) throw new Error("Access request not found");
    const nextStatus = body.status === "approved" ? "approved" : "rejected";
    const assignedRole: UserRole =
      body.role === "admin" || body.role === "manager" ? body.role : "member";
    const assignedTeamId = String(body.teamId || reqItem.requestedTeamId);
    reqItem.status = nextStatus;
    reqItem.reviewedBy = profile.email;
    reqItem.updatedAt = new Date().toISOString();

    if (nextStatus === "approved") {
      const initials = reqItem.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((s) => s[0]?.toUpperCase() || "")
        .join("") || "NU";
      const member: WorkspaceUser = {
        uid: reqItem.requesterUid,
        email: reqItem.email,
        name: reqItem.name,
        initials,
        title: "Approved Member",
        role: assignedRole,
        teamId: assignedTeamId,
        status: "active",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      store.users = [
        member,
        ...store.users.filter((u) => u.uid !== member.uid && u.email !== member.email),
      ];
    }

    recordAudit(
      store,
      nextStatus === "approved" ? "ACCESS_REQUEST_APPROVED" : "ACCESS_REQUEST_REJECTED",
      "governance",
      profile,
      requestId,
      `${nextStatus === "approved" ? "Approved" : "Rejected"} access request for ${reqItem.name} (${reqItem.email})`
    );
    saveStore(store);
    return { ...reqItem };
  }

  if (normalized === "/admin/integrations" && method === "GET") {
    if (!store.integrationKeys) {
      store.integrationKeys = [
        {
          keyId: "key_slack_ops",
          label: "Slack Incident Alerts Webhook",
          provider: "Slack",
          environment: "production",
          keyPreview: "xoxb••••••••8f2a",
          fingerprint: "sha256:9f86d081884c7d65",
          status: "active",
          createdBy: profile.uid,
          createdAt: "2026-11-27T09:10:00.000Z",
          updatedAt: "2026-11-27T09:10:00.000Z",
        },
      ];
      saveStore(store);
    }
    return store.integrationKeys;
  }

  if (normalized === "/admin/integrations" && method === "POST") {
    const rawKey = String(body.rawKey || "").trim();
    const masked =
      rawKey.length >= 8
        ? `${rawKey.slice(0, 4)}••••••••${rawKey.slice(-4)}`
        : "key_••••••••live";
    const now = new Date().toISOString();
    const record: AdminIntegrationKeyRecord = {
      keyId: `key_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: String(body.label || "Custom API Key").trim().slice(0, 100),
      provider: String(body.provider || "Custom").trim().slice(0, 64),
      environment:
        body.environment === "staging" || body.environment === "sandbox"
          ? body.environment
          : "production",
      keyPreview: masked,
      fingerprint: String(body.fingerprint || `fp_${Date.now().toString(36)}`).slice(0, 64),
      status: "active",
      createdBy: profile.uid,
      createdAt: now,
      updatedAt: now,
    };
    store.integrationKeys = [record, ...(store.integrationKeys || [])];
    recordAudit(
      store,
      "API_KEY_INSERTED",
      "governance",
      profile,
      record.keyId,
      `Inserted ${record.provider} API key '${record.label}' (${record.keyPreview})`
    );
    saveStore(store);
    return record;
  }

  const keyRoute = normalized.match(/^\/admin\/integrations\/([^/]+)$/);
  if (keyRoute && method === "PATCH") {
    const keyId = keyRoute[1];
    const item = (store.integrationKeys || []).find((k) => k.keyId === keyId);
    if (!item) throw new Error("Integration key not found");
    if (body.status === "active" || body.status === "revoked") {
      item.status = body.status;
    }
    item.updatedAt = new Date().toISOString();
    recordAudit(
      store,
      "API_KEY_STATUS_CHANGED",
      "governance",
      profile,
      keyId,
      `Set API key '${item.label}' status to ${item.status}`
    );
    saveStore(store);
    return { ...item };
  }

  if (keyRoute && method === "DELETE") {
    const keyId = keyRoute[1];
    const item = (store.integrationKeys || []).find((k) => k.keyId === keyId);
    if (!item) throw new Error("Integration key not found");
    store.integrationKeys = (store.integrationKeys || []).filter((k) => k.keyId !== keyId);
    recordAudit(
      store,
      "API_KEY_DELETED",
      "governance",
      profile,
      keyId,
      `Deleted API key '${item.label}' (${item.keyPreview})`
    );
    saveStore(store);
    return { deleted: true, keyId };
  }

  if (normalized === "/admin/database" && method === "GET") {
    return {
      source: "demo_local",
      collections: {
        decisions: store.decisions,
        ripple_nodes: store.nodes,
        teams: store.teams,
        users: store.users,
        access_requests: store.accessRequests || [],
        audit_logs: store.auditLogs,
        admin_integrations: store.integrationKeys || [],
        workspace_settings: [],
      },
    };
  }

  throw new Error(`Unsupported endpoint: ${method} ${normalized}`);
}
