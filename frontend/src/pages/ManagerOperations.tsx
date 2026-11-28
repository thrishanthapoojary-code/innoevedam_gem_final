import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  GitFork,
  History,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Unlock,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import {
  buildManagerTeamVelocitySeries,
  formatFirestoreErrorForUi,
  GEMINI_API_MODE_OPTIONS,
  GEMINI_MODEL_OPTIONS,
} from "../lib/workspaceRules";
import {
  buildSeedStore,
  computeCompletionPct,
  emitLiveToast,
  formatDualTimestamp,
  type AuditLogEntry,
  type DecisionRecord,
  type RippleNodeRecord,
  type TeamRecord,
} from "../data/seedData";
import { ManagerVelocityChart } from "../components/EnergyAnalyticsHUD";
import type { LiveApiStatusPayload } from "../components/WorkspaceApiStatusCard";
import {
  KineticLiquidItem,
  useKineticSessionSeed,
} from "../components/KineticLiquidMotion";
import { useAuth } from "../context/AuthContext";

type OpsTab = "triage" | "topology" | "api" | "activity";

export default function ManagerOperations() {
  const { profile } = useAuth();
  const { seed: kineticSeed } = useKineticSessionSeed();

  const [activeTab, setActiveTab] = useState<OpsTab>("triage");
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string>("");
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [aiStatus, setAiStatus] = useState<LiveApiStatusPayload | null>(null);
  const [testResult, setTestResult] = useState<string>("");
  const [testingAi, setTestingAi] = useState(false);

  const [logSearch, setLogSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");

  const loadOperations = useCallback(async () => {
    if (!profile) return;
    try {
      const [teamsRes, decisionsRes, logsRes, aiRes] = await Promise.all([
        apiRequest<TeamRecord[]>("/teams", {}, profile).catch(
          () => buildSeedStore().teams
        ),
        apiRequest<DecisionRecord[]>("/decisions", {}, profile).catch(() => {
          const seed = buildSeedStore();
          return seed.decisions.map((d) => ({
            ...d,
            nodes: seed.nodes.filter((n) => n.decisionId === d.decisionId),
          }));
        }),
        apiRequest<AuditLogEntry[]>("/admin/audit-logs", {}, profile).catch(
          () => []
        ),
        apiRequest<LiveApiStatusPayload>("/api/ai/status").catch(() => null),
      ]);

      setTeams(teamsRes && teamsRes.length > 0 ? teamsRes : buildSeedStore().teams);
      setDecisions(decisionsRes || []);
      setLogs(logsRes || []);
      setAiStatus(aiRes);
      setSelectedDecisionId((prev) =>
        prev && (decisionsRes || []).some((d) => d.decisionId === prev)
          ? prev
          : decisionsRes?.[0]?.decisionId || ""
      );
    } catch (err: any) {
      setError(
        formatFirestoreErrorForUi(err, "Failed to load manager operations.")
      );
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadOperations();
    const sync = () => void loadOperations();
    window.addEventListener("ripple-store-updated", sync);
    return () => window.removeEventListener("ripple-store-updated", sync);
  }, [loadOperations]);

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.teamId, t])),
    [teams]
  );

  const activeDecision = useMemo(
    () =>
      decisions.find((d) => d.decisionId === selectedDecisionId) ||
      decisions[0] ||
      null,
    [decisions, selectedDecisionId]
  );

  const velocitySeries = useMemo(
    () => buildManagerTeamVelocitySeries(teams, activeDecision),
    [teams, activeDecision]
  );

  const allBlockedNodes = useMemo(() => {
    const list: Array<{ decision: DecisionRecord; node: RippleNodeRecord }> = [];
    for (const d of decisions) {
      for (const n of d.nodes || []) {
        if (n.blocked && n.status !== "completed" && n.status !== "reversed") {
          list.push({ decision: d, node: n });
        }
      }
    }
    return list;
  }, [decisions]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [logs, logSearch]);

  const handleDecisionStatus = async (
    decisionId: string,
    target: "approved" | "reversed"
  ) => {
    setBusyId(decisionId);
    setBanner("");
    setError("");
    try {
      await apiRequest(
        `/decisions/${decisionId}/status`,
        {
          method: "POST",
          body: JSON.stringify({ status: target }),
        },
        profile
      );
      const msg =
        target === "approved"
          ? "Decision approved and rippled across dependent team arteries."
          : "Decision reversed and rollback playbooks activated.";
      setBanner(msg);
      emitLiveToast({
        teamName: "Executive Command",
        teamColor: target === "approved" ? "#10B981" : "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: target === "approved" ? "emerald" : "crimson",
      });
      await loadOperations();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to update decision.");
      setError(msg);
      emitLiveToast({
        teamName: "Operations Hub",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleResolveBlocker = async (node: RippleNodeRecord) => {
    const teamName = teamMap[node.targetTeamId]?.name || node.targetTeamId;
    const teamColor = teamMap[node.targetTeamId]?.color || "#10B981";
    setBusyId(node.nodeId);
    setBanner("");
    setError("");
    try {
      await apiRequest(
        `/ripples/${node.nodeId}/unblock`,
        { method: "PATCH" },
        profile
      );
      const msg = `Cleared dependency blocker for ${teamName}.`;
      setBanner(msg);
      emitLiveToast({
        teamName,
        teamColor,
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadOperations();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to clear blocker.");
      setError(msg);
      emitLiveToast({
        teamName,
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleToggleDependency = async (team: TeamRecord, depId: string) => {
    setBusyId(`${team.teamId}:${depId}`);
    setBanner("");
    setError("");
    const current = team.dependencies || [];
    const next = current.includes(depId)
      ? current.filter((d) => d !== depId)
      : [...current, depId];
    try {
      await apiRequest(
        `/teams/${team.teamId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ dependencies: next }),
        },
        profile
      );
      const msg = `Updated live artery dependencies for ${team.name} (${next.length} downstream links).`;
      setBanner(msg);
      emitLiveToast({
        teamName: team.name,
        teamColor: team.color,
        message: msg,
        relativeTime: "just now",
        severity: "cyan",
      });
      await loadOperations();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(
        err,
        "Failed to update team dependencies."
      );
      setError(msg);
      emitLiveToast({
        teamName: team.name,
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleRunAiHealthCheck = async () => {
    setTestingAi(true);
    setTestResult("");
    setError("");
    try {
      const res = await apiRequest<{
        status?: string;
        model?: string;
        latency_ms?: number;
        message?: string;
      }>("/api/ai/test", { method: "POST", body: JSON.stringify({}) });
      const latency = typeof res.latency_ms === "number" ? `${res.latency_ms}ms` : "live";
      const msg = res.message
        ? `${res.message} (${latency})`
        : `Verified (${res.model || resolvedModelId}) in ${latency}.`;
      setTestResult(msg);
      emitLiveToast({
        teamName: "Live Gemini API",
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch (err: any) {
      const msg = err?.message || "Live Gemini health check failed.";
      setError(msg);
      emitLiveToast({
        teamName: "Live Gemini API",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setTestingAi(false);
    }
  };

  const resolvedModelId =
    aiStatus?.geminiModel || aiStatus?.model || "gemini-3.1-flash-lite";
  const resolvedModeId =
    aiStatus?.geminiApiMode || "structured_impact_graph";
  const modelMeta = GEMINI_MODEL_OPTIONS.find((m) => m.id === resolvedModelId);
  const modeMeta = GEMINI_API_MODE_OPTIONS.find((m) => m.id === resolvedModeId);

  if (loading) {
    return (
      <div className="h-full w-full flex items-center justify-center obsidian-canvas-bg text-sm text-stone-500 dark:text-stone-400">
        Loading Manager Operations Hub...
      </div>
    );
  }

  return (
    <div className="min-h-full p-5 sm:p-7 max-w-[1380px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
            Elevated Manager Access · Operations Hub
          </p>
          <h1 className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
            Team Operations &amp; Cascade Control
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Approve decisions, clear cross-team blockers, edit live 3D artery
            dependencies, and inspect AI engine status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/decisions/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-bold text-stone-950 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>New AI Decision</span>
          </Link>
          <Link
            to="/command"
            className="inline-flex items-center gap-1.5 rounded-xl liquid-card px-3.5 py-2 text-xs font-semibold text-stone-800 dark:text-stone-100"
          >
            <span>Open 3D Stage</span>
          </Link>
        </div>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-2.5 text-xs font-medium text-rose-900 dark:text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Manager Velocity Graph + KPI Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <KineticLiquidItem
          index={0}
          sessionSeed={kineticSeed}
          scatterIntensity={0.85}
          scrollDisperse={false}
          className="lg:col-span-7"
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-5 space-y-4 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                Active Stream Focus
              </div>
              <select
                aria-label="Select decision stream for velocity graph"
                value={activeDecision?.decisionId || ""}
                onChange={(e) => setSelectedDecisionId(e.target.value)}
                className="rounded-xl app-input px-3 py-1.5 text-xs font-semibold max-w-[280px] focus:border-amber-500 focus:outline-none"
              >
                {decisions.map((d) => (
                  <option key={d.decisionId} value={d.decisionId}>
                    {d.title} ({d.status})
                  </option>
                ))}
              </select>
            </div>

            <ManagerVelocityChart teams={velocitySeries} />
          </div>
        </KineticLiquidItem>

        <KineticLiquidItem
          index={1}
          sessionSeed={kineticSeed}
          scatterIntensity={0.85}
          scrollDisperse={false}
          className="lg:col-span-5"
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-5 flex flex-col justify-between gap-4 h-full">
            <div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
                Operational Snapshot
              </p>
              <h2 className="text-base font-bold text-stone-900 dark:text-white mt-0.5">
                Manager Scope Summary
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl app-subsurface p-3.5">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Pending Approvals
                </p>
                <p className="font-mono text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                  {decisions.filter((d) => d.status === "pending_approval").length}
                </p>
              </div>
              <div className="rounded-xl app-subsurface p-3.5">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Blocked Handoffs
                </p>
                <p className="font-mono text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-1">
                  {allBlockedNodes.length}
                </p>
              </div>
              <div className="rounded-xl app-subsurface p-3.5">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Artery Links
                </p>
                <p className="font-mono text-2xl font-bold tabular-nums text-stone-900 dark:text-white mt-1">
                  {teams.reduce((s, t) => s + (t.dependencies?.length || 0), 0)}
                </p>
              </div>
              <div className="rounded-xl app-subsurface p-3.5">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Audit Events
                </p>
                <p className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
                  {logs.length}
                </p>
              </div>
            </div>

            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              API key management, model changes, and user role approvals remain
              restricted to Workspace Admins in <span className="font-mono">/admin</span>.
            </p>
          </div>
        </KineticLiquidItem>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          {
            id: "triage" as const,
            label: "Approvals & Blockers",
            icon: AlertTriangle,
            badge: allBlockedNodes.length,
          },
          {
            id: "topology" as const,
            label: "Team Arteries",
            icon: GitFork,
            badge: teams.length,
          },
          {
            id: "api" as const,
            label: "Live AI & API Status",
            icon: Cpu,
          },
          {
            id: "activity" as const,
            label: "Activity Logs",
            icon: History,
            badge: logs.length,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                active
                  ? "bg-amber-500 text-stone-950"
                  : "liquid-card text-stone-700 dark:text-stone-200 hover:border-amber-500/40"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {typeof tab.badge === "number" && (
                <span
                  className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md ${
                    active
                      ? "bg-stone-950/15 text-stone-950"
                      : "bg-stone-900/10 dark:bg-white/10"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Decision Approvals & Blocked Handoff Triage */}
      {activeTab === "triage" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="liquid-card rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-stone-900 dark:text-white">
              Decision Lifecycle Queue ({decisions.length})
            </h3>
            <div className="space-y-3">
              {decisions.map((d) => (
                <div
                  key={d.decisionId}
                  className="rounded-xl app-subsurface p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-stone-900 dark:text-white">
                        {d.title}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                        Origin: {teamMap[d.ownerTeamId]?.name || d.ownerTeamId} ·
                        Blast {d.blastRadiusScore}/100 ·{" "}
                        <span className="uppercase font-mono">{d.status}</span>
                      </p>
                    </div>
                    <Link
                      to={`/decisions/${d.decisionId}`}
                      className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline shrink-0"
                    >
                      Inspect
                    </Link>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {d.status !== "approved" && d.status !== "reversed" && (
                      <button
                        type="button"
                        disabled={busyId === d.decisionId}
                        onClick={() =>
                          handleDecisionStatus(d.decisionId, "approved")
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-stone-950 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Ripple</span>
                      </button>
                    )}
                    {d.status !== "reversed" && (
                      <button
                        type="button"
                        disabled={busyId === d.decisionId}
                        onClick={() =>
                          handleDecisionStatus(d.decisionId, "reversed")
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/90 hover:bg-rose-500 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Trigger Rollback</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="liquid-card rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-stone-900 dark:text-white">
              Blocked Cross-Team Handoffs ({allBlockedNodes.length})
            </h3>
            {allBlockedNodes.length === 0 ? (
              <div className="rounded-xl app-subsurface p-6 text-center space-y-1">
                <ShieldCheck className="h-6 w-6 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-stone-900 dark:text-white">
                  No blocked handoffs right now
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  All active team arteries are flowing smoothly.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {allBlockedNodes.map(({ decision, node }) => (
                  <div
                    key={node.nodeId}
                    className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                          {teamMap[node.targetTeamId]?.name || node.targetTeamId}{" "}
                          · {computeCompletionPct(node)}% Complete
                        </p>
                        <p className="text-sm font-semibold text-stone-900 dark:text-white mt-0.5">
                          {decision.title}
                        </p>
                        <p className="text-xs text-stone-600 dark:text-stone-300 mt-1">
                          Blocker: {node.blockerReason || "Pending SLA clearance"}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busyId === node.nodeId}
                        onClick={() => handleResolveBlocker(node)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shrink-0 disabled:opacity-50"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        <span>Clear Blocker</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Team Dependency Topology Editor */}
      {activeTab === "topology" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {teams.map((team) => (
            <div
              key={team.teamId}
              className="liquid-card rounded-2xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: team.color }}
                  />
                  <h3 className="text-sm font-bold text-stone-900 dark:text-white truncate">
                    {team.name}
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                  {(team.dependencies || []).length} downstream arteries
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Lead: {team.lead} · SLA: {team.sla}
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                {teams
                  .filter((other) => other.teamId !== team.teamId)
                  .map((other) => {
                    const linked = (team.dependencies || []).includes(
                      other.teamId
                    );
                    const isBusy = busyId === `${team.teamId}:${other.teamId}`;
                    return (
                      <button
                        key={other.teamId}
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleDependency(team, other.teamId)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                          linked
                            ? "bg-amber-500/20 border-amber-500/50 text-amber-900 dark:text-amber-200"
                            : "app-subsurface border-transparent text-stone-600 dark:text-stone-300 hover:border-stone-400/30"
                        }`}
                      >
                        {linked ? "✓ " : "+ "}
                        {other.shortCode} · {other.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: Read-Only Live AI & API Monitor */}
      {activeTab === "api" && (
        <div className="liquid-card rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-stone-900 dark:text-white">
                Live Gemini API &amp; Free-Tier Failover Status
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Managers can inspect active model configuration and verify API
                responsiveness. Only Admins can change models or manage keys.
              </p>
            </div>
            <button
              type="button"
              disabled={testingAi}
              onClick={handleRunAiHealthCheck}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-stone-950 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{testingAi ? "Testing API..." : "Run Live API Test"}</span>
            </button>
          </div>

          {testResult && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-200">
              {testResult}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl app-subsurface p-4 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                <Cpu className="h-4 w-4 text-amber-500" />
                <span>Selected Model</span>
              </div>
              <p className="font-mono text-sm font-bold text-stone-900 dark:text-white">
                {modelMeta?.label || resolvedModelId}
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                {modelMeta?.tier || "Free Tier · Lowest Cost"}
              </p>
            </div>

            <div className="rounded-xl app-subsurface p-4 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                <Activity className="h-4 w-4 text-amber-500" />
                <span>API Analysis Mode</span>
              </div>
              <p className="text-sm font-bold text-stone-900 dark:text-white">
                {modeMeta?.label || "Structured Impact Graph"}
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Thinking: {aiStatus?.thinkingLevel || "LOW"}
              </p>
            </div>

            <div className="rounded-xl app-subsurface p-4 space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                <ShieldCheck className="h-4 w-4 text-amber-500" />
                <span>Failover Chain</span>
              </div>
              <p className="font-mono text-xs font-semibold text-stone-900 dark:text-white">
                {(
                  aiStatus?.freeFallbackModels || [
                    "gemini-3.1-flash-lite",
                    "gemini-2.5-flash-lite",
                    "gemini-2.5-flash",
                  ]
                ).join(" → ")}
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Auto-switches on free-tier 429/quota limits
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: Execution & Governance Activity Trail */}
      {activeTab === "activity" && (
        <div className="liquid-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-stone-900 dark:text-white">
              Workspace Activity Trail ({filteredLogs.length})
            </h3>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter events or actor..."
                className="w-full rounded-xl app-input pl-8 pr-3 py-1.5 text-xs focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="divide-y divide-stone-900/[0.08] dark:divide-white/[0.08]">
            {filteredLogs.slice(0, 40).map((log) => (
              <div
                key={log.logId}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                      {log.action}
                    </span>
                    <span className="text-stone-500 dark:text-stone-400">
                      {log.actorEmail} ({log.actorRole})
                    </span>
                  </div>
                  <p className="text-stone-800 dark:text-stone-200 font-medium">
                    {log.summary}
                  </p>
                </div>
                <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400 shrink-0">
                  {formatDualTimestamp(log.timestamp).utc}
                </span>
              </div>
            ))}
            {filteredLogs.length === 0 && (
              <p className="py-6 text-center text-xs text-stone-500 dark:text-stone-400">
                No audit events matched your search.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
