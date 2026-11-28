import express from "express";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, "frontend");
const DIST_DIR = path.resolve(FRONTEND_DIR, "dist");
const PORT = Number(process.env.PORT || 3000);

type AllowedGeminiModel =
  | "gemini-3.1-flash-lite"
  | "gemini-4-hydrogen"
  | "gemini-2.5-flash-lite"
  | "gemini-2.5-flash"
  | "gemini-4-neon"
  | "gemini-4-carbon";
type AllowedGeminiApiMode =
  | "structured_impact_graph"
  | "executive_risk_audit"
  | "rapid_triage";
type AllowedThinkingLevel = "LOW" | "MEDIUM" | "HIGH";

const ALLOWED_MODELS = new Set<AllowedGeminiModel>([
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-4-neon",
  "gemini-4-carbon",
]);
const FREE_FLASH_FAILOVER_CHAIN: AllowedGeminiModel[] = [
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];
const ALLOWED_API_MODES = new Set<AllowedGeminiApiMode>([
  "structured_impact_graph",
  "executive_risk_audit",
  "rapid_triage",
]);
const ALLOWED_THINKING_LEVELS = new Set<AllowedThinkingLevel>([
  "LOW",
  "MEDIUM",
  "HIGH",
]);

let activeAiConfig: {
  geminiModel: AllowedGeminiModel;
  geminiApiMode: AllowedGeminiApiMode;
  thinkingLevel: AllowedThinkingLevel;
  updatedAt: string;
} = {
  geminiModel: "gemini-3.1-flash-lite",
  geminiApiMode: "structured_impact_graph",
  thinkingLevel: "LOW",
  updatedAt: new Date().toISOString(),
};

function sanitizeAiConfigInput(raw: Record<string, unknown> | undefined) {
  const m = typeof raw?.geminiModel === "string" ? raw.geminiModel.trim() : "";
  const mode =
    typeof raw?.geminiApiMode === "string" ? raw.geminiApiMode.trim() : "";
  const lvl =
    typeof raw?.thinkingLevel === "string"
      ? raw.thinkingLevel.trim().toUpperCase()
      : "";
  return {
    geminiModel: ALLOWED_MODELS.has(m as AllowedGeminiModel)
      ? (m as AllowedGeminiModel)
      : activeAiConfig.geminiModel,
    geminiApiMode: ALLOWED_API_MODES.has(mode as AllowedGeminiApiMode)
      ? (mode as AllowedGeminiApiMode)
      : activeAiConfig.geminiApiMode,
    thinkingLevel: ALLOWED_THINKING_LEVELS.has(lvl as AllowedThinkingLevel)
      ? (lvl as AllowedThinkingLevel)
      : activeAiConfig.thinkingLevel,
  };
}

function buildThinkingConfig(
  model: AllowedGeminiModel,
  level: AllowedThinkingLevel
) {
  if (
    model === "gemini-3.1-flash-lite" ||
    model === "gemini-2.5-flash-lite" ||
    model === "gemini-2.5-flash"
  ) {
    return undefined;
  }
  const map: Record<AllowedThinkingLevel, ThinkingLevel> = {
    LOW: ThinkingLevel.LOW,
    MEDIUM: ThinkingLevel.MEDIUM,
    HIGH: ThinkingLevel.HIGH,
  };
  return { thinkingLevel: map[level] };
}

function buildSystemInstruction(mode: AllowedGeminiApiMode): string {
  if (mode === "executive_risk_audit") {
    return "You are a chief risk and compliance architect. Prioritize contractual obligations, financial exposure, SLA ceilings, and strict need-to-know redaction boundaries. Return strictly valid JSON matching the schema.";
  }
  if (mode === "rapid_triage") {
    return "You are an incident operations commander running rapid triage. Return concise, immediately executable team checklists, clear 1st-order vs 2nd-order sequencing, and instant rollback commands in valid JSON.";
  }
  return "You are an enterprise organizational intelligence and risk architect. Return strictly structured, realistic, operationally specific decision ripple analyses in valid JSON matching the schema.";
}

// Load local .env files if present (never overrides already-injected platform secrets)
for (const envFile of [".env.local", ".env"]) {
  const full = path.join(__dirname, envFile);
  if (fs.existsSync(full) && typeof (process as any).loadEnvFile === "function") {
    try {
      (process as any).loadEnvFile(full);
    } catch {
      // ignore malformed optional local env file
    }
  }
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

const BOOTSTRAPPED_ADMIN_EMAIL = "uxui688@gmail.com";
let firebaseAppletConfig: FirebaseAppletConfig | null = null;
try {
  const cfgPath = path.join(__dirname, "firebase-applet-config.json");
  if (fs.existsSync(cfgPath)) {
    firebaseAppletConfig = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  }
} catch {
  firebaseAppletConfig = null;
}

// Server-only runtime Gemini API key entered by a verified Admin in Admin Panel -> API Keys
let adminConfiguredGeminiKey = "";
let adminConfiguredVertexMode = false;
let adminKeyMeta: {
  label: string;
  keyPreview: string;
  keyMode: "vertex_express" | "gemini_api";
  updatedAt: string;
  updatedBy: string;
} | null = null;

function maskKeyPreview(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}·······${trimmed.slice(-4)}`;
}

function isVertexExpressKeyFormat(apiKey: string): boolean {
  return apiKey.trim().startsWith("AQ.");
}

function resolveGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    adminConfiguredGeminiKey ||
    ""
  ).trim();
}

function resolveGeminiKeySource(): "server_env" | "admin_panel" | "unconfigured" {
  if ((process.env.GEMINI_API_KEY || process.env.API_KEY || "").trim()) {
    return "server_env";
  }
  if (adminConfiguredGeminiKey.trim()) {
    return "admin_panel";
  }
  return "unconfigured";
}

function createGenAiClient(apiKey: string, vertexai: boolean): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(vertexai ? { vertexai: true } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function buildCandidateGenAiClients(
  overrideKey?: string
): Array<{ vertexai: boolean; client: GoogleGenAI }> {
  const apiKey = (overrideKey || resolveGeminiApiKey()).trim();
  if (!apiKey) {
    throw new Error(
      "No active Gemini API key on the server. Paste your Gemini API key in Admin Panel > API Keys."
    );
  }
  const preferVertex =
    !overrideKey && adminConfiguredGeminiKey && apiKey === adminConfiguredGeminiKey
      ? adminConfiguredVertexMode
      : isVertexExpressKeyFormat(apiKey);

  const modes = preferVertex ? [true, false] : [false, true];
  return modes.map((vertexai) => ({
    vertexai,
    client: createGenAiClient(apiKey, vertexai),
  }));
}

function getGeminiClient(overrideKey?: string): GoogleGenAI {
  return buildCandidateGenAiClients(overrideKey)[0].client;
}

async function verifyAdminFirebaseToken(
  authHeader: string | undefined
): Promise<{ uid: string; email: string }> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw Object.assign(new Error("Missing admin authentication token."), {
      httpStatus: 401,
    });
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    throw Object.assign(new Error("Empty admin authentication token."), {
      httpStatus: 401,
    });
  }
  if (!firebaseAppletConfig?.apiKey || !firebaseAppletConfig?.projectId) {
    throw Object.assign(new Error("Firebase authentication config missing on server."), {
      httpStatus: 500,
    });
  }

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
      firebaseAppletConfig.apiKey
    )}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!lookupRes.ok) {
    throw Object.assign(new Error("Invalid or expired Google sign-in session."), {
      httpStatus: 401,
    });
  }
  const lookupData = (await lookupRes.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
  };
  const fbUser = lookupData.users?.[0];
  if (!fbUser?.localId || !fbUser?.email || !fbUser.emailVerified) {
    throw Object.assign(new Error("Verified Google account required."), {
      httpStatus: 401,
    });
  }

  const uid = fbUser.localId;
  const email = fbUser.email;
  if (email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { uid, email };
  }

  const dbId = encodeURIComponent(
    firebaseAppletConfig.firestoreDatabaseId || "(default)"
  );
  const adminDocRes = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseAppletConfig.projectId
    )}/databases/${dbId}/documents/admins/${encodeURIComponent(uid)}`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
    }
  );
  if (!adminDocRes.ok) {
    throw Object.assign(
      new Error("Admin role required to connect a workspace Gemini API key."),
      { httpStatus: 401 }
    );
  }
  return { uid, email };
}

interface TeamInput {
  teamId: string;
  name: string;
  lead?: string;
  sla?: string;
  headcount?: number;
  dependencies?: string[];
}

function clampString(val: unknown, maxLen: number, fallback = ""): string {
  if (typeof val !== "string") return fallback;
  return val.trim().slice(0, maxLen);
}

function parseGeminiJson(rawText: string): Record<string, any> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned || "{}");
}

function classifyGeminiApiError(
  err: unknown,
  model: string
): { status: number; code: string; message: string } {
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof err === "string"
      ? err
      : "Unknown Gemini API error";

  if (/API_KEY_INVALID|INVALID_ARGUMENT.*API key|400/i.test(rawMessage) && /key/i.test(rawMessage)) {
    return {
      status: 400,
      code: "GEMINI_API_KEY_INVALID",
      message:
        "Gemini API rejected the configured key as invalid. Please paste a valid Gemini API key in Admin Panel > API Keys.",
    };
  }
  if (/PERMISSION_DENIED|403/i.test(rawMessage)) {
    return {
      status: 401,
      code: "GEMINI_PERMISSION_DENIED",
      message:
        "Gemini API returned PERMISSION_DENIED (403). Please verify your Gemini API key and project access in Admin Panel > API Keys.",
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(rawMessage)) {
    return {
      status: 429,
      code: "GEMINI_QUOTA_EXHAUSTED",
      message: `Gemini API quota or rate limit reached on ${model} (429). Wait briefly, choose a free-tier Flash model in Admin Panel, or connect a billing-enabled Gemini API key in Admin Panel > API Keys.`,
    };
  }
  if (/NOT_FOUND|404/i.test(rawMessage)) {
    return {
      status: 404,
      code: "GEMINI_MODEL_NOT_FOUND",
      message: `Gemini model "${model}" was not found (404). Select Gemini 3.1 Flash-Lite or Gemini 4 Flash (Hydrogen) in Admin Console.`,
    };
  }
  return {
    status: 500,
    code: "GEMINI_UPSTREAM_ERROR",
    message: `Gemini API call failed on ${model}: ${rawMessage}`,
  };
}

async function sleepMs(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    const aiConfigured = Boolean(resolveGeminiApiKey());
    res.json({
      status: "ok",
      service: "the-ripple-effect-server",
      aiModel: activeAiConfig.geminiModel,
      aiApiMode: activeAiConfig.geminiApiMode,
      thinkingLevel: activeAiConfig.thinkingLevel,
      aiConfigured,
      aiMode: aiConfigured ? "gemini_live" : "awaiting_api_key",
      timestamp: new Date().toISOString(),
    });
  });

  // Server-side AI engine status (never exposes raw API keys)
  app.get("/api/ai/status", (_req, res) => {
    const activeKey = resolveGeminiApiKey();
    const configured = Boolean(activeKey);
    const billingTier = FREE_FLASH_FAILOVER_CHAIN.includes(
      activeAiConfig.geminiModel
    )
      ? "free"
      : "paid";
    const keyMode = configured
      ? adminConfiguredGeminiKey && activeKey === adminConfiguredGeminiKey
        ? adminConfiguredVertexMode
          ? "vertex_express"
          : "gemini_api"
        : isVertexExpressKeyFormat(activeKey)
        ? "vertex_express"
        : "gemini_api"
      : undefined;
    res.json({
      configured,
      source: resolveGeminiKeySource(),
      keyMode,
      model: activeAiConfig.geminiModel,
      geminiModel: activeAiConfig.geminiModel,
      geminiApiMode: activeAiConfig.geminiApiMode,
      thinkingLevel: activeAiConfig.thinkingLevel,
      billingTier,
      freeFallbackModels: FREE_FLASH_FAILOVER_CHAIN,
      adminKeyMeta,
      updated_at: activeAiConfig.updatedAt,
    });
  });

  // Read & update active Gemini-specific API & model selection (Admin managed)
  app.get("/api/ai/config", (_req, res) => {
    res.json({
      ...activeAiConfig,
      configured: Boolean(resolveGeminiApiKey()),
      source: resolveGeminiKeySource(),
    });
  });

  app.post("/api/ai/config", (req, res) => {
    const sanitized = sanitizeAiConfigInput(req.body);
    activeAiConfig = {
      ...sanitized,
      updatedAt: new Date().toISOString(),
    };
    res.json({
      ...activeAiConfig,
      configured: Boolean(resolveGeminiApiKey()),
      source: resolveGeminiKeySource(),
    });
  });

  // Admin-authenticated endpoint to connect a Gemini API key directly on the server
  app.post("/api/admin/gemini-key", async (req, res) => {
    const start = Date.now();
    try {
      const adminUser = await verifyAdminFirebaseToken(req.headers.authorization);
      const rawKey = clampString(req.body?.rawKey, 512);
      const label = clampString(req.body?.label, 100, "Admin Gemini Key");
      if (rawKey.length < 10) {
        res.status(400).json({ error: "Gemini API key looks too short." });
        return;
      }

      const clientCandidates = buildCandidateGenAiClients(rawKey);
      const candidateModels: AllowedGeminiModel[] = [
        activeAiConfig.geminiModel,
        ...FREE_FLASH_FAILOVER_CHAIN.filter((m) => m !== activeAiConfig.geminiModel),
      ];

      let verifiedModel: AllowedGeminiModel = activeAiConfig.geminiModel;
      let verifiedVertexMode = clientCandidates[0].vertexai;
      let verifiedOk = false;
      let lastErr: unknown = null;

      for (const { vertexai, client } of clientCandidates) {
        for (const candidate of candidateModels) {
          const thinkingConfig = buildThinkingConfig(
            candidate,
            activeAiConfig.thinkingLevel
          );
          try {
            await client.models.generateContent({
              model: candidate,
              contents: 'Respond with JSON {"ok": true}',
              config: {
                ...(thinkingConfig ? { thinkingConfig } : {}),
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: { ok: { type: Type.BOOLEAN } },
                  required: ["ok"],
                },
              },
            });
            verifiedModel = candidate;
            verifiedVertexMode = vertexai;
            verifiedOk = true;
            break;
          } catch (err: unknown) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            // If key endpoint/format mismatch (400/401/403), break inner loop to test alternate Vertex/Gemini endpoint
            if (/API_KEY_INVALID|INVALID_ARGUMENT|PERMISSION_DENIED|401|403/i.test(msg)) {
              break;
            }
            if (/429|RESOURCE_EXHAUSTED|quota|404|NOT_FOUND/i.test(msg)) {
              continue;
            }
            throw err;
          }
        }
        if (verifiedOk) break;
      }

      if (!verifiedOk) {
        throw lastErr || new Error("Could not verify Gemini API key.");
      }

      adminConfiguredGeminiKey = rawKey;
      adminConfiguredVertexMode = verifiedVertexMode;
      if (verifiedModel !== activeAiConfig.geminiModel) {
        activeAiConfig = {
          ...activeAiConfig,
          geminiModel: verifiedModel,
          updatedAt: new Date().toISOString(),
        };
      }
      adminKeyMeta = {
        label,
        keyPreview: maskKeyPreview(rawKey),
        keyMode: verifiedVertexMode ? "vertex_express" : "gemini_api",
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser.email,
      };

      res.json({
        status: "verified",
        configured: true,
        source: resolveGeminiKeySource(),
        keyMode: adminKeyMeta.keyMode,
        model: verifiedModel,
        latency_ms: Date.now() - start,
        keyPreview: adminKeyMeta.keyPreview,
        message: `Connected & verified ${
          verifiedVertexMode ? "Vertex Express" : "Gemini API"
        } key (${adminKeyMeta.keyPreview}) on ${verifiedModel}.`,
      });
    } catch (err: any) {
      if (typeof err?.httpStatus === "number") {
        res.status(err.httpStatus).json({ error: err.message });
        return;
      }
      const classified = classifyGeminiApiError(err, activeAiConfig.geminiModel);
      res.status(classified.status).json({
        code: classified.code,
        error: classified.message,
      });
    }
  });

  app.delete("/api/admin/gemini-key", async (req, res) => {
    try {
      await verifyAdminFirebaseToken(req.headers.authorization);
      adminConfiguredGeminiKey = "";
      adminConfiguredVertexMode = false;
      adminKeyMeta = null;
      res.json({
        cleared: true,
        configured: Boolean(resolveGeminiApiKey()),
        source: resolveGeminiKeySource(),
      });
    } catch (err: any) {
      res.status(typeof err?.httpStatus === "number" ? err.httpStatus : 401).json({
        error: err?.message || "Unauthorized",
      });
    }
  });

  // Live Gemini connectivity test against the selected model & API mode (no fake fallback)
  app.post("/api/ai/test", async (req, res) => {
    const start = Date.now();
    const override = sanitizeAiConfigInput(req.body);
    const targetModel = override.geminiModel;
    const targetMode = override.geminiApiMode;
    const targetThinking = override.thinkingLevel;

    if (!resolveGeminiApiKey()) {
      res.status(412).json({
        code: "GEMINI_API_KEY_MISSING",
        error:
          "No active Gemini API key on the server. Paste your Gemini API key in Admin Panel > API Keys to connect.",
      });
      return;
    }
    try {
      const clientCandidates = buildCandidateGenAiClients();
      const candidateModels: AllowedGeminiModel[] = [
        targetModel,
        ...FREE_FLASH_FAILOVER_CHAIN.filter((m) => m !== targetModel),
      ];
      let verifiedModel: AllowedGeminiModel = targetModel;
      let parsed: Record<string, any> = {};
      let lastErr: unknown = null;
      let verifiedOk = false;

      for (const { vertexai, client } of clientCandidates) {
        for (const candidate of candidateModels) {
          const thinkingConfig = buildThinkingConfig(candidate, targetThinking);
          try {
            const response = await client.models.generateContent({
              model: candidate,
              contents:
                'Respond with a JSON object {"ok": true, "message": "Live Gemini API decision engine verified"}',
              config: {
                ...(thinkingConfig ? { thinkingConfig } : {}),
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    ok: { type: Type.BOOLEAN },
                    message: { type: Type.STRING },
                  },
                  required: ["ok", "message"],
                },
              },
            });
            verifiedModel = candidate;
            adminConfiguredVertexMode = vertexai;
            parsed = parseGeminiJson(response.text || "{}");
            lastErr = null;
            verifiedOk = true;
            break;
          } catch (err: unknown) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            if (/API_KEY_INVALID|INVALID_ARGUMENT|PERMISSION_DENIED|401|403/i.test(msg)) {
              break;
            }
            if (/429|RESOURCE_EXHAUSTED|quota|404|NOT_FOUND/i.test(msg)) {
              continue;
            }
            throw err;
          }
        }
        if (verifiedOk) break;
      }

      if (!verifiedOk && lastErr) {
        throw lastErr;
      }

      const latencyMs = Date.now() - start;
      res.json({
        status: "verified",
        model: verifiedModel,
        keyMode: adminConfiguredVertexMode ? "vertex_express" : "gemini_api",
        geminiApiMode: targetMode,
        thinkingLevel: targetThinking,
        latency_ms: latencyMs,
        message: parsed.message || "Live Gemini API decision engine verified",
      });
    } catch (err: unknown) {
      const classified = classifyGeminiApiError(err, targetModel);
      res.status(classified.status).json({
        code: classified.code,
        error: classified.message,
      });
    }
  });

  // Strict Live Gemini AI Decision Impact & Ripple Analysis (ZERO fake/fallback data)
  app.post("/api/decisions/analyze", async (req, res) => {
    const start = Date.now();
    const body = req.body || {};
    const title = clampString(body.title, 200);
    const summary = clampString(body.summary, 2000);
    const ownerTeamId = clampString(body.ownerTeamId, 64);
    const isConfidential = Boolean(body.isConfidential);
    const classification = clampString(
      body.classification,
      64,
      isConfidential ? "CONFIDENTIAL - EXEC/LEGAL ONLY" : "SCOPED TEAM"
    );
    const financialExposure = clampString(body.financialExposure, 160, "Enterprise Scope");
    const slaExposure = clampString(body.slaExposure, 160, "Standard SLA");
    const rawTeams: TeamInput[] = Array.isArray(body.teams) ? body.teams.slice(0, 30) : [];

    if (!title || !summary) {
      res.status(400).json({ error: "Decision title and summary are required." });
      return;
    }

    if (rawTeams.length === 0) {
      res.status(400).json({ error: "At least one team must be provided for topology analysis." });
      return;
    }

    if (!resolveGeminiApiKey()) {
      res.status(412).json({
        code: "GEMINI_API_KEY_MISSING",
        error:
          "No active Gemini API key on the server. Paste your Gemini API key in Admin Panel > API Keys to run live Gemini decision analysis.",
      });
      return;
    }

    const validTeamMap = new Map<string, TeamInput>();
    for (const t of rawTeams) {
      if (t && typeof t.teamId === "string" && typeof t.name === "string") {
        validTeamMap.set(t.teamId, t);
      }
    }

    const ownerTeam = validTeamMap.get(ownerTeamId);
    const teamContext = Array.from(validTeamMap.values())
      .map((t) => {
        const deps = (t.dependencies || [])
          .map((d) => validTeamMap.get(d)?.name || d)
          .join(", ");
        return `- teamId: "${t.teamId}" | name: "${t.name}" | lead: "${t.lead || "Team Lead"}" | sla: "${t.sla || "Standard"}" | headcount: ${t.headcount || 16} | direct_dependencies: [${deps || "none"}]`;
      })
      .join("\n");

    const todayIso = new Date().toISOString().slice(0, 10);
    const prompt = `Analyze the following real business decision and return a clear, practical, jargon-free impact briefing plus an actionable team ripple plan.

DECISION INPUT:
- Decision Title: ${title}
- Summary & Goals: ${summary}
- Leading Team: ${ownerTeam ? `${ownerTeam.name} (${ownerTeam.teamId})` : ownerTeamId}
- Privacy Level / Classification: ${classification}
- Confidential: ${isConfidential ? "YES (mark sensitive team nodes as need_to_know and provide safe redactedConsequence summaries)" : "NO"}
- Business Scope / Financial Exposure: ${financialExposure}
- Service Target / SLA: ${slaExposure}
- Current Date: ${todayIso}

ORGANIZATION TEAMS & DEPENDENCIES (USE ONLY THESE EXACT teamId VALUES):
${teamContext}

OUTPUT REQUIREMENTS:
1. simpleDescription: Write 2 to 3 clear, plain-English sentences explaining what this decision is doing in simple terms anyone on the team can immediately understand.
2. whatWillHappenSummary: Write 1 to 2 plain-English sentences summarizing the overall real-world chain reaction once this decision is triggered.
3. whatWillHappen: Provide 3 to 5 concise, chronological bullet points explaining specifically WHAT WILL HAPPEN step by step (to customers, contracts/revenue, systems/SLAs, and downstream teams) based directly on the decision input above.
4. bestMethod: Recommend the SINGLE BEST METHOD to execute this decision cleanly and safely:
   - title: Short, memorable name of the recommended approach (e.g., "Contract-First Phased Rollout with Shadow Metering")
   - summary: 2 clear sentences describing how this method works.
   - whyBest: 1 to 2 sentences explaining why this method beats riskier alternatives for this specific decision.
   - steps: 3 to 5 concrete, ordered execution steps anyone can follow.
   - riskGuardrail: The single most important safety check or kill-switch to protect customers/SLAs.
5. approvalRecommendation ("APPROVE", "APPROVE_WITH_GUARDRAILS", or "HOLD_FOR_REVIEW"), executiveRecommendation (2-3 sentences), blastRadiusScore (integer 15-98), and blastRadiusLabel.
6. nodes: 3 to 6 impacted team nodes using ONLY exact teamId values from the organization list above (prefer direct dependencies as orderHop 1 and transitive teams as orderHop 2). Every node must contain concrete, decision-specific consequence, redactedConsequence, actionItem, 3 executable tasks, ownerName, dueDate (YYYY-MM-DD, 5-18 days after ${todayIso}), visibility, reversalStep, and 3 reversalPlaybook steps.`;

    const selectedMode = activeAiConfig.geminiApiMode;
    const candidateModels: AllowedGeminiModel[] = [
      activeAiConfig.geminiModel,
      ...FREE_FLASH_FAILOVER_CHAIN.filter((m) => m !== activeAiConfig.geminiModel),
    ];

    let response: Awaited<ReturnType<ReturnType<typeof getGeminiClient>["models"]["generateContent"]>> | null = null;
    let selectedModel: AllowedGeminiModel = activeAiConfig.geminiModel;
    let lastGeminiError: unknown = null;

    try {
      const clientCandidates = buildCandidateGenAiClients();

      for (const { vertexai, client } of clientCandidates) {
        let shouldSwitchEndpoint = false;
        for (const candidate of candidateModels) {
          const thinkingConfig = buildThinkingConfig(
            candidate,
            activeAiConfig.thinkingLevel
          );

          let attempts = 0;
          while (attempts < 2) {
            attempts += 1;
            try {
              response = await client.models.generateContent({
                model: candidate,
                contents: prompt,
                config: {
                  systemInstruction: buildSystemInstruction(selectedMode),
                  ...(thinkingConfig ? { thinkingConfig } : {}),
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      simpleDescription: { type: Type.STRING },
                      whatWillHappenSummary: { type: Type.STRING },
                      whatWillHappen: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      bestMethod: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          summary: { type: Type.STRING },
                          whyBest: { type: Type.STRING },
                          steps: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                          riskGuardrail: { type: Type.STRING },
                        },
                        required: [
                          "title",
                          "summary",
                          "whyBest",
                          "steps",
                          "riskGuardrail",
                        ],
                      },
                      blastRadiusScore: { type: Type.INTEGER },
                      blastRadiusLabel: { type: Type.STRING },
                      approvalRecommendation: { type: Type.STRING },
                      executiveRecommendation: { type: Type.STRING },
                      nodes: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            targetTeamId: { type: Type.STRING },
                            orderHop: { type: Type.INTEGER },
                            consequence: { type: Type.STRING },
                            redactedConsequence: { type: Type.STRING },
                            actionItem: { type: Type.STRING },
                            tasks: {
                              type: Type.ARRAY,
                              items: { type: Type.STRING },
                            },
                            ownerName: { type: Type.STRING },
                            dueDate: { type: Type.STRING },
                            visibility: { type: Type.STRING },
                            reversalStep: { type: Type.STRING },
                            reversalPlaybook: {
                              type: Type.ARRAY,
                              items: { type: Type.STRING },
                            },
                          },
                          required: [
                            "targetTeamId",
                            "orderHop",
                            "consequence",
                            "redactedConsequence",
                            "actionItem",
                            "tasks",
                            "ownerName",
                            "dueDate",
                            "visibility",
                            "reversalStep",
                            "reversalPlaybook",
                          ],
                        },
                      },
                    },
                    required: [
                      "simpleDescription",
                      "whatWillHappenSummary",
                      "whatWillHappen",
                      "bestMethod",
                      "blastRadiusScore",
                      "blastRadiusLabel",
                      "approvalRecommendation",
                      "executiveRecommendation",
                      "nodes",
                    ],
                  },
                },
              });
              selectedModel = candidate;
              adminConfiguredVertexMode = vertexai;
              break;
            } catch (modelErr: any) {
              lastGeminiError = modelErr;
              const errText = String(modelErr?.message || "");
              const isTransient = /500|503|UNAVAILABLE|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
                errText
              );
              if (isTransient && attempts < 2) {
                await sleepMs(600);
                continue;
              }
              if (/API_KEY_INVALID|INVALID_ARGUMENT|PERMISSION_DENIED|401|403/i.test(errText)) {
                shouldSwitchEndpoint = true;
                break;
              }
              const isModelFailoverEligible =
                /429|RESOURCE_EXHAUSTED|quota|404|NOT_FOUND/i.test(errText);
              if (isModelFailoverEligible) {
                break; // try next free Flash model in real Gemini API
              }
              throw modelErr;
            }
          }

          if (response || shouldSwitchEndpoint) break;
        }
        if (response) break;
      }

      if (!response) {
        throw lastGeminiError || new Error("Gemini API did not return a response.");
      }

      const rawText = (response.text || "").trim();
      if (!rawText) {
        res.status(500).json({
          code: "GEMINI_EMPTY_RESPONSE",
          error: "Gemini returned an empty response. Please try running the analysis again.",
        });
        return;
      }

      const parsed = parseGeminiJson(rawText);
      const simpleDescription = clampString(parsed.simpleDescription, 1200);
      const whatWillHappenSummary = clampString(parsed.whatWillHappenSummary, 800);
      const whatWillHappen: string[] = Array.isArray(parsed.whatWillHappen)
        ? parsed.whatWillHappen
            .filter((item: unknown): item is string => typeof item === "string")
            .map((item: string) => clampString(item, 420))
            .filter(Boolean)
            .slice(0, 6)
        : [];

      const rawMethod =
        parsed.bestMethod && typeof parsed.bestMethod === "object"
          ? parsed.bestMethod
          : {};
      const bestMethod = {
        title: clampString(rawMethod.title, 160),
        summary: clampString(rawMethod.summary, 900),
        whyBest: clampString(rawMethod.whyBest, 600),
        steps: Array.isArray(rawMethod.steps)
          ? rawMethod.steps
              .filter((s: unknown): s is string => typeof s === "string")
              .map((s: string) => clampString(s, 320))
              .filter(Boolean)
              .slice(0, 6)
          : [],
        riskGuardrail: clampString(rawMethod.riskGuardrail, 420),
      };

      const teamIdLookup = new Map<string, string>();
      for (const id of validTeamMap.keys()) {
        teamIdLookup.set(id.toLowerCase(), id);
      }
      const seenTeams = new Set<string>();
      const normalizedNodes = (Array.isArray(parsed.nodes) ? parsed.nodes : [])
        .map((n: any, idx: number) => {
          const rawTid = clampString(n?.targetTeamId, 64);
          const tid = validTeamMap.has(rawTid)
            ? rawTid
            : teamIdLookup.get(rawTid.toLowerCase()) || "";
          if (!tid || !validTeamMap.has(tid) || seenTeams.has(tid)) {
            return null;
          }
          const consequence = clampString(n?.consequence, 1200);
          const actionItem = clampString(n?.actionItem, 1000);
          if (!consequence || !actionItem) {
            return null;
          }
          seenTeams.add(tid);
          const team = validTeamMap.get(tid)!;
          const rawTasks: string[] = Array.isArray(n.tasks)
            ? n.tasks
                .filter((x: unknown): x is string => typeof x === "string")
                .map((x: string) => clampString(x, 240))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          const rawPlaybook: string[] = Array.isArray(n.reversalPlaybook)
            ? n.reversalPlaybook
                .filter((x: unknown): x is string => typeof x === "string")
                .map((x: string) => clampString(x, 280))
                .filter(Boolean)
                .slice(0, 6)
            : [];
          const dueFallback = new Date(Date.now() + (7 + idx * 2) * 86400000)
            .toISOString()
            .slice(0, 10);

          return {
            targetTeamId: tid,
            orderHop: Number(n.orderHop) === 2 ? 2 : 1,
            consequence,
            redactedConsequence: clampString(n.redactedConsequence, 600, consequence.slice(0, 260)),
            actionItem,
            tasks: rawTasks.map((label, tIdx) => ({
              id: `task_${idx}_${tIdx + 1}`,
              label,
              done: false,
            })),
            ownerName: clampString(n.ownerName, 120, team.lead || "Team Lead"),
            dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(n.dueDate || ""))
              ? String(n.dueDate)
              : dueFallback,
            visibility:
              n.visibility === "need_to_know" || isConfidential
                ? "need_to_know"
                : "org_wide",
            reversalStep: clampString(n.reversalStep, 1000),
            reversalPlaybook: rawPlaybook,
          };
        })
        .filter(Boolean);

      if (
        !simpleDescription ||
        whatWillHappen.length === 0 ||
        !bestMethod.title ||
        !bestMethod.summary ||
        normalizedNodes.length === 0
      ) {
        res.status(500).json({
          code: "GEMINI_INCOMPLETE_RESPONSE",
          error:
            "Gemini returned an incomplete analysis payload. Please click Analyze Ripple Impact to retry.",
        });
        return;
      }

      const rec = String(parsed.approvalRecommendation || "APPROVE_WITH_GUARDRAILS").toUpperCase();
      const approvalRecommendation =
        rec === "APPROVE" || rec === "HOLD_FOR_REVIEW" ? rec : "APPROVE_WITH_GUARDRAILS";

      res.json({
        engine: "gemini_live",
        model: selectedModel,
        apiMode: selectedMode,
        thinkingLevel: activeAiConfig.thinkingLevel,
        latencyMs: Date.now() - start,
        simpleDescription,
        whatWillHappenSummary: whatWillHappenSummary || whatWillHappen[0],
        whatWillHappen,
        bestMethod,
        blastRadiusScore: Math.max(
          1,
          Math.min(100, Math.round(Number(parsed.blastRadiusScore) || 50))
        ),
        blastRadiusLabel: clampString(parsed.blastRadiusLabel, 80, "Gemini Impact Analysis"),
        approvalRecommendation,
        executiveRecommendation: clampString(
          parsed.executiveRecommendation,
          1000,
          bestMethod.summary
        ),
        nodes: normalizedNodes,
      });
    } catch (err: unknown) {
      console.error("Live Gemini decision analysis error:", err);
      const classified = classifyGeminiApiError(err, selectedModel);
      res.status(classified.status).json({
        code: classified.code,
        error: classified.message,
      });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  const isDevMode =
    process.env.NODE_ENV === "development" ||
    (!fs.existsSync(DIST_DIR) && process.env.NODE_ENV !== "production");

  if (isDevMode) {
    let createViteServer: any;
    try {
      const frontendRequire = createRequire(path.join(FRONTEND_DIR, "package.json"));
      const vitePkgPath = frontendRequire.resolve("vite/package.json");
      const viteDir = path.dirname(vitePkgPath);
      const vitePkg = JSON.parse(fs.readFileSync(vitePkgPath, "utf8"));
      const esmRel =
        vitePkg?.exports?.["."]?.import?.default ||
        vitePkg?.exports?.["."]?.import ||
        vitePkg?.module ||
        "dist/node/index.js";
      const viteEntry = path.resolve(viteDir, esmRel);
      const viteMod = await import(pathToFileURL(viteEntry).href);
      createViteServer = viteMod.createServer;
    } catch {
      const viteMod = await import("vite");
      createViteServer = viteMod.createServer;
    }

    const vite = await createViteServer({
      root: FRONTEND_DIR,
      configFile: path.resolve(FRONTEND_DIR, "vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== "true",
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.use((_req, res) => {
      res.sendFile(path.join(DIST_DIR, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`The Ripple Effect server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
