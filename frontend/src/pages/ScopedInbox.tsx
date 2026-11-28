import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Search, Shuffle } from "lucide-react";
import RippleMessageCard from "../components/RippleMessageCard";
import WorkspaceApiStatusCard from "../components/WorkspaceApiStatusCard";
import {
  KineticLiquidItem,
  useKineticSessionSeed,
} from "../components/KineticLiquidMotion";
import { apiRequest } from "../lib/api";
import { formatFirestoreErrorForUi } from "../lib/workspaceRules";
import {
  buildSeedStore,
  computeCompletionPct,
  emitLiveToast,
  type RippleNodeRecord,
  type TeamRecord,
} from "../data/seedData";
import { useAuth } from "../context/AuthContext";

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "pending", label: "Pending" },
  { id: "completed", label: "Completed" },
  { id: "reversed", label: "Reversed" },
] as const;

export default function ScopedInbox() {
  const { profile } = useAuth();
  const { seed: kineticSeed, reshuffle } = useKineticSessionSeed();

  const [scopeFilter, setScopeFilter] = useState<"cross_org" | "team_only">(
    "cross_org"
  );
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [ripples, setRipples] = useState<RippleNodeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");

  const loadScopedRipples = useCallback(async () => {
    setLoading(true);
    try {
      const [teamsRes, ripplesRes] = await Promise.all([
        apiRequest<TeamRecord[]>("/teams", {}, profile).catch(() => []),
        apiRequest<RippleNodeRecord[]>("/my-ripples", {}, profile).catch(() => []),
      ]);
      const baseline = buildSeedStore();
      setTeams(teamsRes && teamsRes.length > 0 ? teamsRes : baseline.teams);
      setRipples(
        ripplesRes && ripplesRes.length > 0 ? ripplesRes : baseline.nodes
      );
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadScopedRipples();
    const sync = () => void loadScopedRipples();
    window.addEventListener("ripple-store-updated", sync);
    return () => window.removeEventListener("ripple-store-updated", sync);
  }, [loadScopedRipples]);

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.teamId, t])),
    [teams]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ripples.filter((r) => {
      if (
        scopeFilter === "team_only" &&
        profile?.teamId &&
        r.targetTeamId !== profile.teamId
      ) {
        return false;
      }
      if (statusFilter !== "all" && r.status !== statusFilter) {
        return false;
      }
      if (q) {
        const teamName = (teamMap[r.targetTeamId]?.name || "").toLowerCase();
        const hit =
          (r.decisionTitle || "").toLowerCase().includes(q) ||
          (r.actionItem || "").toLowerCase().includes(q) ||
          (r.ownerName || "").toLowerCase().includes(q) ||
          teamName.includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [ripples, scopeFilter, profile?.teamId, statusFilter, searchQuery, teamMap]);

  const metrics = useMemo(() => {
    const total = filtered.length;
    const activeCount = filtered.filter((n) => n.status === "active").length;
    const blockedCount = filtered.filter((n) => n.blocked).length;
    const redactedCount = filtered.filter((n) => n.isRedacted).length;
    const avgPct =
      total === 0
        ? 0
        : Math.round(
            filtered.reduce((sum, n) => sum + computeCompletionPct(n), 0) / total
          );
    return { total, activeCount, blockedCount, redactedCount, avgPct };
  }, [filtered]);

  const handleToggleTask = async (nodeId: string, taskId: string) => {
    const targetNode = ripples.find((r) => r.nodeId === nodeId);
    const teamName = teamMap[targetNode?.targetTeamId || ""]?.name || "Team";
    const teamColor = teamMap[targetNode?.targetTeamId || ""]?.color || "#10B981";
    const wasDone = targetNode?.tasks?.find((t) => t.id === taskId)?.done;
    setBusyId(nodeId);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/tasks/${taskId}`,
        { method: "PATCH" },
        profile
      );
      if (updated) {
        setRipples((prev) =>
          prev.map((r) => (r.nodeId === nodeId ? { ...r, ...updated } : r))
        );
      }
      const msg = `${teamName} execution gate ${wasDone ? "reopened" : "completed"} and saved.`;
      setBanner(msg);
      emitLiveToast({
        teamName,
        teamColor,
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadScopedRipples();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to update task.");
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

  const handleAck = async (nodeId: string) => {
    const targetNode = ripples.find((r) => r.nodeId === nodeId);
    const teamName = teamMap[targetNode?.targetTeamId || ""]?.name || "Team";
    const teamColor = teamMap[targetNode?.targetTeamId || ""]?.color || "#06B6D4";
    setBusyId(nodeId);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/acknowledge`,
        { method: "PATCH" },
        profile
      );
      if (updated) {
        setRipples((prev) =>
          prev.map((r) => (r.nodeId === nodeId ? { ...r, ...updated } : r))
        );
      }
      const msg = `${teamName} handoff acknowledged and saved.`;
      setBanner(msg);
      emitLiveToast({
        teamName,
        teamColor,
        message: msg,
        relativeTime: "just now",
        severity: "cyan",
      });
      await loadScopedRipples();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to acknowledge handoff.");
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

  const handleComplete = async (nodeId: string) => {
    const targetNode = ripples.find((r) => r.nodeId === nodeId);
    const teamName = teamMap[targetNode?.targetTeamId || ""]?.name || "Team";
    const teamColor = teamMap[targetNode?.targetTeamId || ""]?.color || "#10B981";
    setBusyId(nodeId);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/complete`,
        { method: "PATCH" },
        profile
      );
      if (updated) {
        setRipples((prev) =>
          prev.map((r) => (r.nodeId === nodeId ? { ...r, ...updated } : r))
        );
      }
      const msg = `${teamName} marked all deliverables 100% complete.`;
      setBanner(msg);
      emitLiveToast({
        teamName,
        teamColor,
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadScopedRipples();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to mark ripple complete.");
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

  return (
    <div className="min-h-full p-5 sm:p-7 max-w-[1380px] mx-auto space-y-6">
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-baseline gap-3">
            <h1 className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
              Ripple Inbox
            </h1>
            <span className="font-mono text-xs tabular-nums text-stone-500 dark:text-stone-400">
              {filtered.length} cards
            </span>
          </div>
          <WorkspaceApiStatusCard profile={profile} teams={teams} compact />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              reshuffle();
              emitLiveToast({
                teamName: "Ripple Inbox",
                teamColor: "#F59E0B",
                message: "Reshuffled ripple card layout.",
                relativeTime: "just now",
                severity: "amber",
              });
            }}
            title="Replay randomized scatter-to-align layout"
            className="liquid-card liquid-card-interactive rounded-xl px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 inline-flex items-center gap-1.5"
          >
            <Shuffle className="h-3.5 w-3.5 text-amber-500" />
            <span>Reshuffle</span>
          </button>

          <div className="inline-flex rounded-xl app-subsurface p-1">
            <button
              type="button"
              onClick={() => setScopeFilter("cross_org")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                scopeFilter === "cross_org"
                  ? "bg-amber-500 text-stone-950 font-bold"
                  : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              All Teams
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter("team_only")}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                scopeFilter === "team_only"
                  ? "bg-amber-500 text-stone-950 font-bold"
                  : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              My Team
            </button>
          </div>
        </div>
      </div>

      {banner && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-2.5 text-xs font-medium text-rose-900 dark:text-rose-200 flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Energy Analytics 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KineticLiquidItem
          index={0}
          sessionSeed={kineticSeed}
          scatterIntensity={1.05}
          scrollStrength={0.75}
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-4 space-y-2 h-full">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Active Ripples
            </p>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold tabular-nums text-stone-900 dark:text-white">
                {metrics.activeCount}
              </span>
              <span className="font-mono text-xs tabular-nums text-emerald-600 dark:text-emerald-400">
                of {metrics.total}
              </span>
            </div>
          </div>
        </KineticLiquidItem>

        <KineticLiquidItem
          index={1}
          sessionSeed={kineticSeed}
          scatterIntensity={1.05}
          scrollStrength={0.75}
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-4 space-y-2 h-full">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Avg Completion
            </p>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold tabular-nums text-stone-900 dark:text-white">
                {metrics.avgPct}%
              </span>
              <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-400">
                Checklist
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-stone-900/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-amber-500 transition-all duration-300"
                style={{ width: `${Math.max(4, metrics.avgPct)}%` }}
              />
            </div>
          </div>
        </KineticLiquidItem>

        <KineticLiquidItem
          index={2}
          sessionSeed={kineticSeed}
          scatterIntensity={1.05}
          scrollStrength={0.75}
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-4 space-y-2 h-full">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Blocked
            </p>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold tabular-nums text-stone-900 dark:text-white">
                {metrics.blockedCount}
              </span>
              <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                {metrics.blockedCount > 0 ? "Needs review" : "Clear"}
              </span>
            </div>
          </div>
        </KineticLiquidItem>

        <KineticLiquidItem
          index={3}
          sessionSeed={kineticSeed}
          scatterIntensity={1.05}
          scrollStrength={0.75}
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-4 space-y-2 h-full">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Confidential Hidden
            </p>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold tabular-nums text-stone-900 dark:text-white">
                {metrics.redactedCount}
              </span>
              <span className="text-xs font-medium text-stone-500 dark:text-stone-400 truncate max-w-[120px] capitalize">
                {profile?.role || "member"}
              </span>
            </div>
          </div>
        </KineticLiquidItem>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl app-subsurface p-1 gap-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                statusFilter === tab.id
                  ? "bg-white dark:bg-white/15 text-stone-900 dark:text-white border border-stone-900/10 dark:border-white/15 shadow-sm"
                  : "border border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter ripples..."
            className="w-full rounded-xl app-input pl-8 pr-3 py-2 text-xs focus:border-amber-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Ripple Card Grid */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="liquid-card rounded-2xl p-5 h-56 animate-pulse opacity-60"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="liquid-glass rounded-2xl p-12 text-center text-sm text-stone-500 dark:text-stone-400">
          No ripple cards match this filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map((node, idx) => {
            const team = teamMap[node.targetTeamId];
            return (
              <KineticLiquidItem
                key={node.nodeId}
                index={10 + idx}
                sessionSeed={kineticSeed}
                scatterIntensity={1.15}
                scrollDisperse
                scrollStrength={0.95}
              >
                <RippleMessageCard
                  node={{
                    ...node,
                    completionPct: computeCompletionPct(node),
                  }}
                  teamName={team?.name || node.targetTeamId}
                  decisionTitle={node.decisionTitle}
                  decisionId={node.decisionId}
                  busy={busyId === node.nodeId}
                  onAcknowledge={handleAck}
                  onComplete={handleComplete}
                  onToggleTask={handleToggleTask}
                />
              </KineticLiquidItem>
            );
          })}
        </div>
      )}
    </div>
  );
}
