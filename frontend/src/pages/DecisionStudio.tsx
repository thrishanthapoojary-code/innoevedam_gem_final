import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Cpu,
  Eye,
  FileText,
  GitBranch,
  Loader2,
  Lock,
  Orbit,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  Wand2,
} from "lucide-react";
import RippleMessageCard from "../components/RippleMessageCard";
import { apiRequest } from "../lib/api";
import {
  formatAiRecommendationForSave,
  formatFirestoreErrorForUi,
  validateLiveGeminiAnalysis,
  type GeminiDecisionAnalysisPayload,
} from "../lib/workspaceRules";
import {
  emitLiveToast,
  type DisclosureClassification,
  type TeamRecord,
  type VisibilityScope,
} from "../data/seedData";
import { useAuth } from "../context/AuthContext";

interface DraftRippleRow {
  targetTeamId: string;
  orderHop: 1 | 2;
  consequence: string;
  redactedConsequence?: string;
  actionItem: string;
  tasks?: { id: string; label: string; done: boolean }[];
  ownerName: string;
  dueDate: string;
  visibility: VisibilityScope;
  reversalStep: string;
  reversalPlaybook?: string[];
}

interface LiveGeminiStatus {
  configured: boolean;
  model?: string;
  geminiModel?: string;
  geminiApiMode?: string;
  billingTier?: "free" | "paid";
}

const SCENARIO_PRESETS = [
  {
    title: "Require Short-Lived 15-Minute API Tokens for Enterprise Accounts",
    summary:
      "Replace permanent static API keys with 15-minute rotating OAuth tokens and client certificates across all enterprise banking accounts.",
    ownerTeamId: "team_security_infra",
    classification: "CONFIDENTIAL - EXEC/LEGAL ONLY" as DisclosureClassification,
    financialExposure: "$9.2M Banking Renewals",
    slaExposure: "<4ms Auth Latency",
  },
  {
    title: "Launch 15-Minute Dedicated Emergency Support Plan",
    summary:
      "Introduce a $36k/year Enterprise Support add-on with guaranteed 15-minute 24/7 engineering response and shared Slack incident channels.",
    ownerTeamId: "team_customer_support",
    classification: "SCOPED TEAM" as DisclosureClassification,
    financialExposure: "$1.8M Annual Upsell",
    slaExposure: "15m 24/7 Response",
  },
];

export default function DecisionStudio() {
  const { profile } = useAuth();
  const navigate = useNavigate();

  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [aiStatus, setAiStatus] = useState<LiveGeminiStatus | null>(null);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [ownerTeamId, setOwnerTeamId] = useState("team_product_ops");
  const [classification, setClassification] = useState<DisclosureClassification>(
    "SCOPED TEAM"
  );
  const [financialExposure, setFinancialExposure] = useState(
    "$3.4M Enterprise Pipeline"
  );
  const [slaExposure, setSlaExposure] = useState("99.99% Uptime Target");
  const [rows, setRows] = useState<DraftRippleRow[]>([]);
  const [aiAssessment, setAiAssessment] =
    useState<GeminiDecisionAnalysisPayload | null>(null);
  const [previewDispatchStatus, setPreviewDispatchStatus] = useState<
    "active" | "pending" | "reversed"
  >("active");
  const [analyzing, setAnalyzing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest<TeamRecord[]>("/teams", {}, profile)
      .then((res) => {
        const list = res || [];
        setTeams(list);
        if (list.length > 0) {
          const match = list.find((t) => t.teamId === profile?.teamId);
          setOwnerTeamId(match?.teamId || list[0].teamId);
        }
      })
      .catch((err) => {
        setError(formatFirestoreErrorForUi(err, "Failed to load organization teams."));
      });
    const fetchStatus = () => {
      apiRequest<LiveGeminiStatus>("/api/ai/status")
        .then((status) => setAiStatus(status))
        .catch(() => setAiStatus({ configured: false }));
    };
    fetchStatus();
    window.addEventListener("ripple-store-updated", fetchStatus);
    return () => window.removeEventListener("ripple-store-updated", fetchStatus);
  }, [profile]);

  const isConfidential = classification === "CONFIDENTIAL - EXEC/LEGAL ONLY";

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.teamId, t])),
    [teams]
  );

  const blastPreview = useMemo(() => {
    const hop1Count = rows.filter((r) => r.orderHop === 1).length;
    const hop2Count = rows.filter((r) => r.orderHop === 2).length;
    const headcount =
      rows.length > 0
        ? rows.reduce(
            (sum, r) => sum + (teamMap[r.targetTeamId]?.headcount || 16),
            teamMap[ownerTeamId]?.headcount || 16
          )
        : 0;
    return {
      score: aiAssessment ? aiAssessment.blastRadiusScore : null,
      hop1Count,
      hop2Count,
      headcount,
    };
  }, [rows, teamMap, ownerTeamId, aiAssessment]);

  const applyPreset = (preset: (typeof SCENARIO_PRESETS)[number]) => {
    setTitle(preset.title);
    setSummary(preset.summary);
    setOwnerTeamId(preset.ownerTeamId);
    setClassification(preset.classification);
    setFinancialExposure(preset.financialExposure);
    setSlaExposure(preset.slaExposure);
    setAiAssessment(null);
    setRows([]);
    setError("");
    emitLiveToast({
      teamName: "Decision Studio",
      teamColor: "#F59E0B",
      message: `Loaded scenario "${preset.title}" — click Analyze Ripple Impact to run Gemini.`,
      relativeTime: "just now",
      severity: "amber",
    });
  };

  const handleAnalyze = async () => {
    if (!title.trim() || !summary.trim()) {
      const msg = "Please enter a decision title and summary first.";
      setError(msg);
      emitLiveToast({
        teamName: "Decision Studio",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
      return;
    }
    setError("");
    setAnalyzing(true);
    try {
      const rawRes = await apiRequest<unknown>(
        "/decisions/analyze",
        {
          method: "POST",
          body: JSON.stringify({
            title: title.trim(),
            summary: summary.trim(),
            ownerTeamId,
            isConfidential,
            classification,
            financialExposure,
            slaExposure,
            teams,
          }),
        },
        profile
      );

      // Strictly enforce live Gemini response — reject any simulated/fallback payload
      const verified = validateLiveGeminiAnalysis(rawRes);

      const mapped: DraftRippleRow[] = verified.nodes.map((n) => ({
        targetTeamId: n.targetTeamId,
        orderHop: n.orderHop,
        consequence: n.consequence,
        redactedConsequence: n.redactedConsequence,
        actionItem: n.actionItem,
        tasks: n.tasks,
        ownerName: n.ownerName || teamMap[n.targetTeamId]?.lead || "Team Lead",
        dueDate: n.dueDate,
        visibility: n.visibility,
        reversalStep: n.reversalStep,
        reversalPlaybook: n.reversalPlaybook,
      }));

      setAiAssessment(verified);
      setRows(mapped);
      emitLiveToast({
        teamName: "Live Gemini API",
        teamColor: "#10B981",
        message: `Analysis complete (${verified.model}): mapped ${mapped.length} team ripple plans (Score ${verified.blastRadiusScore}/100).`,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch (err: any) {
      // Never retain stale or fake results when Gemini fails
      setAiAssessment(null);
      setRows([]);
      const msg =
        err?.message ||
        "Live Gemini API analysis failed. Connect a valid Gemini API key in Admin Panel > API Keys.";
      setError(msg);
      emitLiveToast({
        teamName: "Live Gemini API",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const addTeamRow = () => {
    const candidate = teams.find((t) => t.teamId !== ownerTeamId) || teams[0];
    if (!candidate) {
      emitLiveToast({
        teamName: "Decision Studio",
        teamColor: "#EF4444",
        message: "Teams are still loading — please wait a moment and try again.",
        relativeTime: "just now",
        severity: "crimson",
      });
      return;
    }
    setRows((prev) => [
      ...prev,
      {
        targetTeamId: candidate.teamId,
        orderHop: 1,
        consequence: "",
        actionItem: "",
        ownerName: candidate.lead,
        dueDate: new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10),
        visibility: isConfidential ? "need_to_know" : "org_wide",
        reversalStep: "",
      },
    ]);
    emitLiveToast({
      teamName: candidate.name,
      teamColor: candidate.color,
      message: `Added ${candidate.name} ripple row to the execution plan.`,
      relativeTime: "just now",
      severity: "cyan",
    });
  };

  const updateRow = <K extends keyof DraftRippleRow>(
    idx: number,
    key: K,
    val: DraftRippleRow[K]
  ) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        if (key === "targetTeamId") {
          const t = teamMap[val as string];
          return {
            ...r,
            targetTeamId: val as string,
            ownerName: t?.lead || r.ownerName,
          };
        }
        return { ...r, [key]: val };
      })
    );
  };

  const handleLaunch = async (
    targetStatus: "approved" | "pending_approval" | "draft"
  ) => {
    if (!title.trim() || !summary.trim()) {
      const msg = "Decision title and summary are required.";
      setError(msg);
      emitLiveToast({
        teamName: "Decision Studio",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
      return;
    }
    setPublishing(true);
    setError("");
    try {
      const created = await apiRequest<{ decisionId: string }>(
        "/decisions",
        {
          method: "POST",
          body: JSON.stringify({
            title: title.trim(),
            summary: summary.trim(),
            ownerTeamId,
            isConfidential,
            classification,
            financialExposure,
            slaExposure,
            blastRadiusScore: blastPreview.score ?? 50,
            blastRadiusLabel: aiAssessment?.blastRadiusLabel,
            affectedHeadcount: blastPreview.headcount,
            aiRecommendation: aiAssessment
              ? formatAiRecommendationForSave(aiAssessment)
              : undefined,
            status: targetStatus,
            nodes: rows,
          }),
        },
        profile
      );
      emitLiveToast({
        teamName: teamMap[ownerTeamId]?.name || "Decision Studio",
        teamColor: "#10B981",
        message:
          targetStatus === "approved"
            ? `Saved & approved "${title.trim()}" (${rows.length} team ripples live in 3D).`
            : `Saved "${title.trim()}" for approval with ${rows.length} impacted teams.`,
        relativeTime: "just now",
        severity: "emerald",
      });
      navigate(`/command?decision=${created.decisionId}`);
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to save decision.");
      setError(msg);
      emitLiveToast({
        teamName: "Decision Studio",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="min-h-full p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
            Decision Studio
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                aiStatus?.configured ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            <span className="font-mono font-semibold text-stone-700 dark:text-stone-200">
              {aiStatus?.configured
                ? `Live Gemini API Connected · ${aiStatus.geminiModel || aiStatus.model || "gemini-3.1-flash-lite"}`
                : "Gemini API Key Required · Add in Admin Panel > API Keys"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {SCENARIO_PRESETS.map((preset, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => applyPreset(preset)}
              className="liquid-card liquid-card-interactive rounded-xl px-3.5 py-2 text-xs font-semibold text-stone-800 dark:text-stone-200 inline-flex items-center gap-2 whitespace-nowrap active:scale-95"
            >
              <Wand2 className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Example {idx + 1}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          data-testid="gemini-analysis-error"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-3.5 text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2.5"
        >
          <AlertCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">Live Gemini Analysis Unavailable</p>
            <p className="text-xs leading-relaxed opacity-90">{error}</p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5 liquid-glass rounded-2xl p-6 space-y-5">
          <h2 className="text-lg font-bold text-stone-900 dark:text-white border-b border-stone-200 dark:border-white/10 pb-3">
            1. Describe the Decision
          </h2>

          <div>
            <label
              htmlFor="decision-title-input"
              className="block text-sm font-semibold text-stone-700 dark:text-stone-200 mb-1.5"
            >
              Decision Title
            </label>
            <input
              id="decision-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Introduce Seat + Usage Overages on Growth Tier"
              className="w-full rounded-xl app-input px-4 py-2.5 text-[15px] focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="decision-summary-input"
              className="block text-sm font-semibold text-stone-700 dark:text-stone-200 mb-1.5"
            >
              Summary &amp; Goals
            </label>
            <textarea
              id="decision-summary-input"
              rows={4}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Explain what is changing, when it takes effect, and what teams need to know..."
              className="w-full rounded-xl app-input px-4 py-2.5 text-sm leading-relaxed focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="decision-owner-team"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-200 mb-1.5"
              >
                Leading Team
              </label>
              <select
                id="decision-owner-team"
                value={ownerTeamId}
                onChange={(e) => setOwnerTeamId(e.target.value)}
                className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm font-medium focus:border-amber-500 focus:outline-none"
              >
                {teams.map((t) => (
                  <option key={t.teamId} value={t.teamId}>
                    {t.name} ({t.lead})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="decision-privacy-level"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-200 mb-1.5"
              >
                Privacy Level
              </label>
              <select
                id="decision-privacy-level"
                value={classification}
                onChange={(e) =>
                  setClassification(e.target.value as DisclosureClassification)
                }
                className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm font-medium focus:border-amber-500 focus:outline-none"
              >
                <option value="CONFIDENTIAL - EXEC/LEGAL ONLY">
                  Confidential (Need-to-Know)
                </option>
                <option value="SCOPED TEAM">Affected Teams</option>
                <option value="ORG-WIDE">Everyone (Org-Wide)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="decision-business-scope"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-200 mb-1.5"
              >
                Business Scope
              </label>
              <input
                id="decision-business-scope"
                type="text"
                value={financialExposure}
                onChange={(e) => setFinancialExposure(e.target.value)}
                className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="decision-service-target"
                className="block text-sm font-semibold text-stone-700 dark:text-stone-200 mb-1.5"
              >
                Service Target
              </label>
              <input
                id="decision-service-target"
                type="text"
                value={slaExposure}
                onChange={(e) => setSlaExposure(e.target.value)}
                className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={analyzing}
            onClick={handleAnalyze}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-3 text-sm font-bold text-stone-950 active:scale-95 disabled:opacity-60 transition-all shadow-sm"
          >
            {analyzing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>
              {analyzing
                ? "Sending to Gemini API..."
                : "Analyze Ripple Impact"}
            </span>
          </button>
        </div>

        <div className="xl:col-span-7 space-y-6">
          <motion.div
            layout
            className="liquid-glass rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center"
          >
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl border border-amber-500/35 bg-amber-500/10 flex flex-col items-center justify-center shrink-0">
                <span className="font-mono text-2xl font-extrabold text-amber-700 dark:text-amber-300">
                  {blastPreview.score !== null ? blastPreview.score : "—"}
                </span>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  {blastPreview.score !== null ? "/100" : "Gemini"}
                </span>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                  Impact Score
                </p>
                <p className="text-sm font-bold text-stone-900 dark:text-white mt-0.5">
                  {aiAssessment
                    ? `${blastPreview.hop1Count} Direct · ${blastPreview.hop2Count} Indirect`
                    : "Run Gemini Analysis"}
                </p>
              </div>
            </div>

            <div className="rounded-xl app-subsurface p-4">
              <p className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                People Involved
              </p>
              <p className="font-mono text-2xl font-bold text-stone-900 dark:text-white mt-1 inline-flex items-center gap-2">
                <Users className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                {aiAssessment ? blastPreview.headcount : "—"}
              </p>
            </div>

            <div className="rounded-xl app-subsurface p-4">
              <p className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                Privacy Rule
              </p>
              <p className="text-sm font-bold text-amber-700 dark:text-amber-300 mt-1.5 inline-flex items-center gap-1.5">
                <Lock className="h-4 w-4" />
                {isConfidential
                  ? "Hide Details Outside Team"
                  : "Standard Team Access"}
              </p>
            </div>
          </motion.div>

          {analyzing && (
            <div className="liquid-glass rounded-2xl p-6 border border-amber-500/35 flex items-center gap-4">
              <Loader2 className="h-6 w-6 text-amber-500 animate-spin shrink-0" />
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-stone-900 dark:text-white">
                  Analyzing decision with live Gemini API...
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Generating plain-language overview, what will happen next, the best execution method, and impacted team plans.
                </p>
              </div>
            </div>
          )}

          {aiAssessment && !analyzing && (
            <div
              data-testid="gemini-live-brief"
              className="liquid-glass liquid-sheen rounded-2xl p-6 border border-amber-500/35 space-y-5"
            >
              {/* Top Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-900/[0.08] dark:border-white/[0.08] pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Cpu className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-stone-900 dark:text-white">
                    Live Gemini Decision Brief
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {aiAssessment.model}
                    {typeof aiAssessment.latencyMs === "number"
                      ? ` · ${aiAssessment.latencyMs}ms`
                      : ""}
                  </span>
                </div>

                <span
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide ${
                    aiAssessment.approvalRecommendation === "APPROVE"
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
                      : aiAssessment.approvalRecommendation === "HOLD_FOR_REVIEW"
                      ? "bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-300"
                      : "bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300"
                  }`}
                >
                  {aiAssessment.approvalRecommendation.replace(/_/g, " ")}
                </span>
              </div>

              {/* 1. Simple Description */}
              <div className="rounded-xl app-subsurface p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                  <FileText className="h-3.5 w-3.5" />
                  <span>Simple Description</span>
                </div>
                <p className="text-sm text-stone-800 dark:text-stone-100 leading-relaxed">
                  {aiAssessment.simpleDescription}
                </p>
              </div>

              {/* 2. What Will Happen */}
              <div className="rounded-xl app-subsurface p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                  <GitBranch className="h-3.5 w-3.5" />
                  <span>What Will Happen</span>
                </div>
                <p className="text-sm font-medium text-stone-800 dark:text-stone-200 leading-relaxed">
                  {aiAssessment.whatWillHappenSummary}
                </p>
                <ol className="space-y-2">
                  {aiAssessment.whatWillHappen.map((outcome, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2.5 text-sm text-stone-700 dark:text-stone-300 leading-relaxed"
                    >
                      <span className="h-5 w-5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <span>{outcome}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* 3. Best Method */}
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.08] dark:bg-emerald-500/[0.1] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                    <Compass className="h-4 w-4" />
                    <span>Best Method to Execute</span>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {aiAssessment.blastRadiusLabel} ({aiAssessment.blastRadiusScore}/100)
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-stone-900 dark:text-white">
                    {aiAssessment.bestMethod.title}
                  </h3>
                  <p className="text-sm text-stone-800 dark:text-stone-200 leading-relaxed">
                    {aiAssessment.bestMethod.summary}
                  </p>
                  {aiAssessment.bestMethod.whyBest && (
                    <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                      <span className="font-bold text-emerald-800 dark:text-emerald-300">
                        Why this works best:{" "}
                      </span>
                      {aiAssessment.bestMethod.whyBest}
                    </p>
                  )}
                </div>

                {aiAssessment.bestMethod.steps.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-stone-600 dark:text-stone-300">
                      Recommended Execution Steps
                    </p>
                    <ul className="space-y-1.5">
                      {aiAssessment.bestMethod.steps.map((step, sIdx) => (
                        <li
                          key={sIdx}
                          className="flex items-start gap-2 text-xs text-stone-800 dark:text-stone-200 leading-relaxed"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiAssessment.bestMethod.riskGuardrail && (
                  <div className="rounded-lg bg-white/60 dark:bg-black/25 border border-stone-900/[0.08] dark:border-white/10 px-3 py-2 flex items-start gap-2 text-xs text-stone-700 dark:text-stone-200">
                    <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-stone-900 dark:text-white">
                        Safety Guardrail:{" "}
                      </strong>
                      {aiAssessment.bestMethod.riskGuardrail}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="liquid-glass rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-900 dark:text-white">
                2. Affected Teams &amp; Undo Plans ({rows.length})
              </h2>
              <button
                type="button"
                onClick={addTeamRow}
                className="inline-flex items-center gap-1.5 rounded-xl app-subsurface px-3.5 py-2 text-sm font-semibold text-stone-800 dark:text-stone-200 hover:border-amber-500/40 active:scale-95 transition-all"
              >
                <Plus className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <span>Add Team</span>
              </button>
            </div>

            {rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 py-10 px-4 text-center text-sm text-stone-500 dark:text-stone-400">
                Fill out the decision on the left and click{" "}
                <span className="font-semibold text-amber-700 dark:text-amber-300">
                  Analyze Ripple Impact
                </span>{" "}
                to query the live Gemini API for a simple description, what will happen, the best execution method, and impacted team plans.
              </div>
            ) : (
              <div className="space-y-4 max-h-[380px] overflow-y-auto pr-1">
                {rows.map((row, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl app-subsurface p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          value={row.targetTeamId}
                          onChange={(e) =>
                            updateRow(idx, "targetTeamId", e.target.value)
                          }
                          className="rounded-xl app-input px-3 py-2 text-sm font-semibold"
                        >
                          {teams.map((t) => (
                            <option key={t.teamId} value={t.teamId}>
                              {t.name}
                            </option>
                          ))}
                        </select>

                        <select
                          value={row.orderHop}
                          onChange={(e) =>
                            updateRow(
                              idx,
                              "orderHop",
                              Number(e.target.value) === 2 ? 2 : 1
                            )
                          }
                          className="rounded-xl app-input px-3 py-2 text-sm font-medium"
                        >
                          <option value={1}>1st-Order Direct</option>
                          <option value={2}>2nd-Order Downstream</option>
                        </select>

                        <select
                          value={row.visibility}
                          onChange={(e) =>
                            updateRow(
                              idx,
                              "visibility",
                              e.target.value as VisibilityScope
                            )
                          }
                          className="rounded-xl app-input px-3 py-2 text-sm font-medium"
                        >
                          <option value="org_wide">Org-Wide</option>
                          <option value="need_to_know">Need-to-Know</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const removedName =
                            teamMap[row.targetTeamId]?.name || row.targetTeamId;
                          setRows((prev) => prev.filter((_, i) => i !== idx));
                          emitLiveToast({
                            teamName: removedName,
                            teamColor: "#F59E0B",
                            message: `Removed ${removedName} row from draft plan.`,
                            relativeTime: "just now",
                            severity: "amber",
                          });
                        }}
                        aria-label={`Remove team row ${idx + 1}`}
                        className="rounded-xl p-2 text-stone-500 hover:bg-rose-500/15 hover:text-rose-500 active:scale-95"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <textarea
                        rows={2}
                        value={row.consequence}
                        onChange={(e) =>
                          updateRow(idx, "consequence", e.target.value)
                        }
                        placeholder="Impact on team..."
                        className="rounded-xl app-input p-2.5 text-sm"
                      />
                      <textarea
                        rows={2}
                        value={row.actionItem}
                        onChange={(e) =>
                          updateRow(idx, "actionItem", e.target.value)
                        }
                        placeholder="Required action..."
                        className="rounded-xl app-input p-2.5 text-sm"
                      />
                      <textarea
                        rows={2}
                        value={row.reversalStep}
                        onChange={(e) =>
                          updateRow(idx, "reversalStep", e.target.value)
                        }
                        placeholder="Undo plan..."
                        className="rounded-xl app-input p-2.5 text-sm"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-stone-200 dark:border-white/10 pt-4">
              <button
                type="button"
                disabled={publishing}
                onClick={() => handleLaunch("pending_approval")}
                className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-sm font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-500/25 active:scale-95 disabled:opacity-50 transition-all"
              >
                Save for Approval
              </button>

              <button
                type="button"
                disabled={publishing}
                onClick={() => handleLaunch("approved")}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-sm font-bold text-white dark:text-stone-950 active:scale-95 disabled:opacity-50 transition-all"
              >
                <Orbit className="h-4 w-4" />
                <span>
                  {publishing
                    ? "Publishing..."
                    : "Approve & Open in 3D"}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {rows.length > 0 && (
        <section className="space-y-4 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Eye className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              <h2 className="text-lg font-bold text-stone-900 dark:text-white">
                Team Notification Preview ({rows.length})
              </h2>
            </div>

            <div className="inline-flex rounded-xl app-subsurface p-1 gap-1">
              {(
                [
                  { id: "active", label: "Approved" },
                  { id: "pending", label: "Waiting" },
                  { id: "reversed", label: "Reversed" },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setPreviewDispatchStatus(mode.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all active:scale-95 ${
                    previewDispatchStatus === mode.id
                      ? "bg-amber-500 text-stone-950"
                      : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white"
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {rows.map((row, idx) => (
              <RippleMessageCard
                key={`${row.targetTeamId}_${idx}`}
                node={{
                  ...row,
                  status: previewDispatchStatus,
                  updatedAt: new Date().toISOString(),
                }}
                teamName={teamMap[row.targetTeamId]?.name || row.targetTeamId}
                decisionTitle={title || "Decision Preview"}
                previewMode
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
