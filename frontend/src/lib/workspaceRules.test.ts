import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAdminDecisionGraphSeries,
  buildManagerTeamVelocitySeries,
  DEFAULT_GEMINI_ENGINE_CONFIG,
  formatAiRecommendationForSave,
  formatFirestoreErrorForUi,
  getRoleCapabilities,
  isNotificationUnreadForUser,
  isNotificationVisibleToUser,
  looksLikeGeminiApiKey,
  resolveOnboardingRolePlan,
  validateGeminiEngineConfig,
  validateLiveGeminiAnalysis,
} from "./workspaceRules.ts";

test("resolveOnboardingRolePlan grants immediate active member to any standard Gmail user", () => {
  const plan = resolveOnboardingRolePlan({
    email: "alex.rivera@gmail.com",
    emailVerified: true,
    bootstrappedAdminEmail: "uxui688@gmail.com",
    selectedRole: "member",
  });

  assert.equal(plan.assignedRole, "member");
  assert.equal(plan.assignedStatus, "active");
  assert.equal(plan.requiresAdminApprovalForRequestedRole, false);
  assert.equal(plan.requestedRoleToQueue, null);
});

test("resolveOnboardingRolePlan keeps user as active member and queues admin approval when Manager or Admin is selected", () => {
  const managerPlan = resolveOnboardingRolePlan({
    email: "priya.patel@gmail.com",
    emailVerified: true,
    bootstrappedAdminEmail: "uxui688@gmail.com",
    selectedRole: "manager",
  });

  assert.equal(managerPlan.assignedRole, "member");
  assert.equal(managerPlan.assignedStatus, "active");
  assert.equal(managerPlan.requiresAdminApprovalForRequestedRole, true);
  assert.equal(managerPlan.requestedRoleToQueue, "manager");

  const adminPlan = resolveOnboardingRolePlan({
    email: "sam.chen@gmail.com",
    emailVerified: true,
    bootstrappedAdminEmail: "uxui688@gmail.com",
    selectedRole: "admin",
  });

  assert.equal(adminPlan.assignedRole, "member");
  assert.equal(adminPlan.assignedStatus, "active");
  assert.equal(adminPlan.requiresAdminApprovalForRequestedRole, true);
  assert.equal(adminPlan.requestedRoleToQueue, "admin");
});

test("resolveOnboardingRolePlan grants immediate admin to bootstrapped owner email", () => {
  const ownerPlan = resolveOnboardingRolePlan({
    email: "UXUI688@gmail.com",
    emailVerified: true,
    bootstrappedAdminEmail: "uxui688@gmail.com",
    selectedRole: "member",
  });

  assert.equal(ownerPlan.assignedRole, "admin");
  assert.equal(ownerPlan.assignedStatus, "active");
  assert.equal(ownerPlan.requiresAdminApprovalForRequestedRole, false);
  assert.equal(ownerPlan.requestedRoleToQueue, null);
});

test("resolveOnboardingRolePlan preserves existing manager role and only queues upgrade to admin", () => {
  const existingManagerSelectingManager = resolveOnboardingRolePlan({
    email: "lead@gmail.com",
    emailVerified: true,
    bootstrappedAdminEmail: "uxui688@gmail.com",
    existingRole: "manager",
    selectedRole: "manager",
  });
  assert.equal(existingManagerSelectingManager.assignedRole, "manager");
  assert.equal(
    existingManagerSelectingManager.requiresAdminApprovalForRequestedRole,
    false
  );

  const existingManagerSelectingAdmin = resolveOnboardingRolePlan({
    email: "lead@gmail.com",
    emailVerified: true,
    bootstrappedAdminEmail: "uxui688@gmail.com",
    existingRole: "manager",
    selectedRole: "admin",
  });
  assert.equal(existingManagerSelectingAdmin.assignedRole, "manager");
  assert.equal(
    existingManagerSelectingAdmin.requiresAdminApprovalForRequestedRole,
    true
  );
  assert.equal(existingManagerSelectingAdmin.requestedRoleToQueue, "admin");
});

test("validateGeminiEngineConfig accepts free-tier Flash models and rejects deprecated models", () => {
  assert.equal(DEFAULT_GEMINI_ENGINE_CONFIG.geminiModel, "gemini-3.1-flash-lite");

  const flash25 = validateGeminiEngineConfig({
    geminiModel: "gemini-2.5-flash-lite",
    geminiApiMode: "rapid_triage",
    thinkingLevel: "low",
  });
  assert.deepEqual(flash25, {
    geminiModel: "gemini-2.5-flash-lite",
    geminiApiMode: "rapid_triage",
    thinkingLevel: "LOW",
  });

  const validPaid = validateGeminiEngineConfig({
    geminiModel: "gemini-4-neon",
    geminiApiMode: "executive_risk_audit",
    thinkingLevel: "high",
  });
  assert.deepEqual(validPaid, {
    geminiModel: "gemini-4-neon",
    geminiApiMode: "executive_risk_audit",
    thinkingLevel: "HIGH",
  });

  const invalid = validateGeminiEngineConfig({
    geminiModel: "gemini-1.5-pro",
    geminiApiMode: "unsupported_mode",
    thinkingLevel: "MINIMAL",
  });
  assert.deepEqual(invalid, DEFAULT_GEMINI_ENGINE_CONFIG);
});

test("formatFirestoreErrorForUi parses structured Firestore error JSON into clean UI copy", () => {
  const raw = JSON.stringify({
    error: "Missing or insufficient permissions.",
    operationType: "write",
    path: "teams,decisions,ripple_nodes",
    authInfo: { email: "uxui688@gmail.com" },
  });
  const formatted = formatFirestoreErrorForUi(new Error(raw));
  assert.equal(
    formatted,
    "Missing or insufficient permissions. — WRITE on teams,decisions,ripple_nodes (uxui688@gmail.com)"
  );
});

test("getRoleCapabilities enforces Member < Manager < Admin tiers and universal 3D + API visibility", () => {
  const member = getRoleCapabilities("member");
  const manager = getRoleCapabilities("manager");
  const admin = getRoleCapabilities("admin");

  // Every user sees 3D orb, artery ripples, and API status
  assert.equal(member.canView3DOrbAndArteries, true);
  assert.equal(manager.canView3DOrbAndArteries, true);
  assert.equal(admin.canView3DOrbAndArteries, true);
  assert.equal(member.canViewApiStatus, true);
  assert.equal(manager.canViewApiStatus, true);
  assert.equal(admin.canViewApiStatus, true);

  // Member has baseline access only
  assert.equal(member.canAccessManagerOps, false);
  assert.equal(member.canManageTeamDependencies, false);
  assert.equal(member.canAccessStudio, false);
  assert.equal(member.canAccessAdminConsole, false);
  assert.equal(member.graphFormat, "member_dual_arc");

  // Manager has elevated operational access beyond Member, below Admin
  assert.equal(manager.canAccessStudio, true);
  assert.equal(manager.canAccessManagerOps, true);
  assert.equal(manager.canManageTeamDependencies, true);
  assert.equal(manager.canTriageBlockedHandoffs, true);
  assert.equal(manager.canInspectWorkspaceAuditLogs, true);
  assert.equal(manager.canTestAiEngine, true);
  assert.equal(manager.canAccessAdminConsole, false);
  assert.equal(manager.canManageApiKeysAndModels, false);
  assert.equal(manager.graphFormat, "manager_velocity_matrix");

  // Admin has full governance access + distinct graph format
  assert.equal(admin.canAccessAdminConsole, true);
  assert.equal(admin.canManageApiKeysAndModels, true);
  assert.equal(admin.canManageMembersAndRequests, true);
  assert.equal(admin.graphFormat, "admin_governance_bar_trend");
});

test("buildAdminDecisionGraphSeries and buildManagerTeamVelocitySeries compute deterministic chart series", () => {
  const series = buildAdminDecisionGraphSeries([
    {
      decisionId: "dec_1",
      title: "EU Cloud Migration",
      blastRadiusScore: 86,
      status: "approved",
      nodes: [
        { status: "completed", blocked: false, tasks: [{ done: true }] },
        {
          status: "active",
          blocked: true,
          tasks: [{ done: true }, { done: false }],
        },
      ],
    },
  ]);

  assert.equal(series.length, 1);
  assert.equal(series[0].blastScore, 86);
  assert.equal(series[0].readinessPct, 75);
  assert.equal(series[0].blockedCount, 1);

  const teamVelocity = buildManagerTeamVelocitySeries(
    [
      { teamId: "t1", shortCode: "ENG", name: "Core Eng", color: "#06B6D4", dependencies: ["t2"] },
      { teamId: "t2", shortCode: "OPS", name: "Ops", color: "#EA8C2A", dependencies: [] },
    ],
    {
      ownerTeamId: "t1",
      nodes: [
        {
          targetTeamId: "t2",
          orderHop: 1,
          status: "active",
          blocked: true,
          tasks: [{ done: true }, { done: false }],
        },
      ],
    }
  );

  assert.equal(teamVelocity[0].orderHop, 0);
  assert.equal(teamVelocity[0].completionPct, 100);
  assert.equal(teamVelocity[1].orderHop, 1);
  assert.equal(teamVelocity[1].completionPct, 50);
  assert.equal(teamVelocity[1].blocked, true);
});

test("validateLiveGeminiAnalysis rejects simulated/fallback payloads and validates live Gemini output", () => {
  // Reject simulated/fallback payloads
  assert.throws(
    () =>
      validateLiveGeminiAnalysis({
        engine: "topology_analyzer",
        simpleDescription: "Fake",
        whatWillHappen: ["Something"],
        bestMethod: { title: "Fallback", summary: "Fake", whyBest: "", steps: [], riskGuardrail: "" },
        nodes: [{ targetTeamId: "t1", consequence: "Fake" }],
      }),
    /outdated "topology_analyzer" payload|live Gemini payload/i
  );

  // Reject incomplete payloads missing plain-language sections
  assert.throws(
    () =>
      validateLiveGeminiAnalysis({
        engine: "gemini_live",
        simpleDescription: "",
        whatWillHappen: [],
        bestMethod: { title: "", summary: "", whyBest: "", steps: [], riskGuardrail: "" },
        nodes: [],
      }),
    /missing required plain-language summary/i
  );

  // Accept complete live Gemini output
  const valid = validateLiveGeminiAnalysis({
    engine: "gemini_live",
    model: "gemini-3.1-flash-lite",
    apiMode: "structured_impact_graph",
    thinkingLevel: "LOW",
    latencyMs: 842,
    simpleDescription:
      "This adds usage-based overage billing above 250k monthly API calls for Growth Tier accounts while grandfathering existing annual contracts.",
    whatWillHappenSummary:
      "Billing and Legal must lock contract addenda first, followed by Sales and Support enablement ahead of customer renewal notices.",
    whatWillHappen: [
      "Billing & Pricing configures metered metering rules for accounts crossing 250k monthly events.",
      "Legal publishes renewal addenda so existing annual accounts stay protected until renewal.",
      "Sales and Support handle proactive outreach and pricing questions 7 days before launch.",
    ],
    bestMethod: {
      title: "Phased Contract-First Rollout with 30-Day Shadow Metering",
      summary:
        "Turn on silent usage alerts for 30 days before charging overages, lock Legal addenda first, and enable Sales/Support playbooks 7 days prior.",
      whyBest:
        "Prevents surprise customer invoices and renewal churn across the $6.8M pipeline while validating metering accuracy.",
      steps: [
        "Finalize Legal addenda and Billing metering rules in sandbox.",
        "Enable non-billing shadow usage alerts for Growth accounts.",
        "Ship Sales and Support enablement playbooks 7 days before outreach.",
      ],
      riskGuardrail:
        "Keep a 1-click billing-waiver feature flag active for 60 days post-launch.",
    },
    blastRadiusScore: 76,
    blastRadiusLabel: "High Cross-Functional Impact",
    approvalRecommendation: "APPROVE_WITH_GUARDRAILS",
    executiveRecommendation:
      "Approve with phased shadow metering so renewal accounts experience zero billing surprises.",
    nodes: [
      {
        targetTeamId: "team_billing_pricing",
        orderHop: 1,
        consequence: "Must deploy metered overage threshold logic above 250k events.",
        redactedConsequence: "Update billing metering logic for Growth tier.",
        actionItem: "Configure 250k threshold and shadow billing alerts.",
        tasks: [{ id: "t1", label: "Deploy shadow metering", done: false }],
        ownerName: "Elena Rostova",
        dueDate: "2026-12-10",
        visibility: "org_wide",
        reversalStep: "Disable overage charge flag and revert to flat seat pricing.",
        reversalPlaybook: ["Toggle off overage flag", "Issue automatic invoice credit"],
      },
    ],
  });

  assert.equal(valid.engine, "gemini_live");
  assert.equal(valid.whatWillHappen.length, 3);
  assert.equal(valid.bestMethod.steps.length, 3);
  assert.equal(valid.nodes.length, 1);

  const savedRec = formatAiRecommendationForSave(valid);
  assert.ok(savedRec.includes("[APPROVE_WITH_GUARDRAILS]"));
  assert.ok(savedRec.includes("Phased Contract-First Rollout"));
  assert.ok(savedRec.length <= 980);
});

test("looksLikeGeminiApiKey detects AIza Gemini API keys and AQ. Vertex Express keys", () => {
  assert.equal(looksLikeGeminiApiKey("AIzaSyD-example-123456"), true);
  assert.equal(looksLikeGeminiApiKey("AQ.Ab8RN6ExampleKeywhJQ"), true);
  assert.equal(looksLikeGeminiApiKey("xoxb-slack-bot-token"), false);
  assert.equal(looksLikeGeminiApiKey(""), false);
});

test("notification visibility enforces boss-notified-on-accept and users-notified-on-boss-add", () => {
  const admin = { uid: "u_admin", role: "admin" as const };
  const manager = { uid: "u_mgr", role: "manager" as const };
  const member1 = { uid: "u_mem1", role: "member" as const };
  const member2 = { uid: "u_mem2", role: "member" as const };

  // User accepts ripple -> boss (admin & manager) notified, not member
  const userAcceptNotif = {
    recipientScope: "boss" as const,
    actorUid: "u_mem1",
    readBy: ["u_mem1"],
  };
  assert.equal(isNotificationVisibleToUser(userAcceptNotif, admin), true);
  assert.equal(isNotificationVisibleToUser(userAcceptNotif, manager), true);
  assert.equal(isNotificationVisibleToUser(userAcceptNotif, member1), false);
  assert.equal(isNotificationVisibleToUser(userAcceptNotif, member2), false);
  assert.equal(isNotificationUnreadForUser(userAcceptNotif, admin.uid), true);

  // Boss adds new decision or member -> users notified (not the boss who created it)
  const bossAddNotif = {
    recipientScope: "users" as const,
    actorUid: "u_admin",
    readBy: ["u_admin"],
  };
  assert.equal(isNotificationVisibleToUser(bossAddNotif, member1), true);
  assert.equal(isNotificationVisibleToUser(bossAddNotif, manager), true);
  assert.equal(isNotificationVisibleToUser(bossAddNotif, admin), false);
  assert.equal(isNotificationUnreadForUser(bossAddNotif, member1.uid), true);

  // Boss approves/updates specific user -> only target user notified
  const directUserNotif = {
    recipientScope: "user" as const,
    recipientUid: "u_mem1",
    actorUid: "u_admin",
    readBy: ["u_admin"],
  };
  assert.equal(isNotificationVisibleToUser(directUserNotif, member1), true);
  assert.equal(isNotificationVisibleToUser(directUserNotif, member2), false);
  assert.equal(
    isNotificationUnreadForUser({ ...directUserNotif, readBy: ["u_admin", "u_mem1"] }, "u_mem1"),
    false
  );
});

test("DEMO_ACCOUNTS provides active manager and member accounts without demo admin", async () => {
  const { DEMO_ACCOUNTS } = await import("../data/seedData.ts");
  assert.equal("admin" in DEMO_ACCOUNTS, false);
  assert.equal(DEMO_ACCOUNTS.manager.role, "manager");
  assert.equal(DEMO_ACCOUNTS.manager.status, "active");
  assert.equal(DEMO_ACCOUNTS.member.role, "member");
  assert.equal(DEMO_ACCOUNTS.member.status, "active");
  assert.notEqual(DEMO_ACCOUNTS.manager.uid, DEMO_ACCOUNTS.member.uid);
});
