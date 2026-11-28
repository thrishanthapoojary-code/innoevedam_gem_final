import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  Orbit,
  RotateCcw,
} from "lucide-react";
import RippleMessageCard from "../components/RippleMessageCard";
import { apiRequest } from "../lib/api";
import { formatFirestoreErrorForUi } from "../lib/workspaceRules";
import {
  computeCompletionPct,
  emitLiveToast,
  formatDualTimestamp,
  type DecisionRecord,
  type RippleNodeRecord,
  type TeamRecord,
} from "../data/seedData";
import { useAuth } from "../context/AuthContext";

export default function DecisionDetail() {
  const { id } = useParams();
  const { profile } = useAuth();
  const [decision, setDecision] = useState<DecisionRecord | null>(null);
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [busyNodeId, setBusyNodeId] = useState("");
  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [decRes, teamsRes] = await Promise.all([
        apiRequest<DecisionRecord>(`/decisions/${id}`, {}, profile),
        apiRequest<TeamRecord[]>("/teams", {}, profile).catch(() => []),
      ]);
      setDecision(decRes);
      setTeams(teamsRes || []);
      setError("");
    } catch (err: any) {
      setError(formatFirestoreErrorForUi(err, "Failed to load decision details."));
    } finally {
      setLoading(false);
    }
  }, [id, profile]);

  useEffect(() => {
    void load();
  }, [load]);

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.teamId, t])),
    [teams]
  );

  const transition = async (status: "approved" | "reversed") => {
    setUpdating(true);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<DecisionRecord>(
        `/decisions/${id}/status`,
        {
          method: "POST",
          body: JSON.stringify({ status }),
        },
        profile
      );
      setDecision(updated);
      const msg =
        status === "approved"
          ? `Approved "${updated.title}" — downstream ripples live.`
          : `Reversed "${updated.title}" — rollback playbooks activated.`;
      setBanner(msg);
      emitLiveToast({
        teamName: "Executive Command",
        teamColor: status === "approved" ? "#10B981" : "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: status === "approved" ? "emerald" : "crimson",
      });
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to update decision status.");
      setError(msg);
      emitLiveToast({
        teamName: "Executive Command",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setUpdating(false);
    }
  };

  const handleAcknowledge = async (nodeId: string) => {
    const node = decision?.nodes?.find((n) => n.nodeId === nodeId);
    const teamName = teamMap[node?.targetTeamId || ""]?.name || "Team";
    const teamColor = teamMap[node?.targetTeamId || ""]?.color || "#06B6D4";
    setBusyNodeId(nodeId);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/acknowledge`,
        { method: "PATCH" },
        profile
      );
      if (updated) {
        setDecision((prev) =>
          prev
            ? {
                ...prev,
                nodes: (prev.nodes || []).map((n) =>
                  n.nodeId === nodeId ? { ...n, ...updated } : n
                ),
              }
            : prev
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
      await load();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to acknowledge ripple.");
      setError(msg);
      emitLiveToast({
        teamName,
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyNodeId("");
    }
  };

  const handleComplete = async (nodeId: string) => {
    const node = decision?.nodes?.find((n) => n.nodeId === nodeId);
    const teamName = teamMap[node?.targetTeamId || ""]?.name || "Team";
    const teamColor = teamMap[node?.targetTeamId || ""]?.color || "#10B981";
    setBusyNodeId(nodeId);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/complete`,
        { method: "PATCH" },
        profile
      );
      if (updated) {
        setDecision((prev) =>
          prev
            ? {
                ...prev,
                nodes: (prev.nodes || []).map((n) =>
                  n.nodeId === nodeId ? { ...n, ...updated } : n
                ),
              }
            : prev
        );
      }
      const msg = `${teamName} marked ripple 100% complete.`;
      setBanner(msg);
      emitLiveToast({
        teamName,
        teamColor,
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await load();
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
      setBusyNodeId("");
    }
  };

  const handleToggleTask = async (nodeId: string, taskId: string) => {
    const node = decision?.nodes?.find((n) => n.nodeId === nodeId);
    const teamName = teamMap[node?.targetTeamId || ""]?.name || "Team";
    const teamColor = teamMap[node?.targetTeamId || ""]?.color || "#10B981";
    const wasDone = node?.tasks?.find((t) => t.id === taskId)?.done;
    setBusyNodeId(nodeId);
    setBanner("");
    setError("");
    try {
      const updated = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/tasks/${taskId}`,
        { method: "PATCH" },
        profile
      );
      if (updated) {
        setDecision((prev) =>
          prev
            ? {
                ...prev,
                nodes: (prev.nodes || []).map((n) =>
                  n.nodeId === nodeId ? { ...n, ...updated } : n
                ),
              }
            : prev
        );
      }
      const msg = `${teamName} task ${wasDone ? "reopened" : "completed"} and saved.`;
      setBanner(msg);
      emitLiveToast({
        teamName,
        teamColor,
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await load();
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
      setBusyNodeId("");
    }
  };

  if (loading && !decision) {
    return (
      <div className="p-8 text-base text-slate-500 dark:text-slate-400">
        Loading decision details...
      </div>
    );
  }

  if (!decision) {
    return (
      <div className="p-8 max-w-2xl mx-auto space-y-4">
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/15 p-5 text-sm text-rose-900 dark:text-rose-200 flex items-start gap-3"
        >
          <AlertCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
          <div className="space-y-2">
            <p className="font-bold">Could not load decision</p>
            <p className="text-xs opacity-90">
              {error || "This decision record could not be found or accessed."}
            </p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-lg bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-stone-950"
              >
                Retry
              </button>
              <Link
                to="/command"
                className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
              >
                Return to 3D Command Center
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const hop1 = (decision.nodes || []).filter((n) => n.orderHop === 1);
  const hop2 = (decision.nodes || []).filter((n) => n.orderHop === 2);
  const dual = formatDualTimestamp(decision.createdAt);
  const isDecisionReversed = decision.status === "reversed";
  const canManage =
    profile?.role === "admin" ||
    profile?.role === "manager" ||
    profile?.uid === decision.ownerId;

  return (
    <div className="min-h-full p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <Link
          to={`/command?decision=${decision.decisionId}`}
          className="inline-flex items-center gap-2 text-sm font-bold text-cyan-600 dark:text-cyan-400 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to 3D Command Center</span>
        </Link>

        <Link
          to={`/command?decision=${decision.decisionId}`}
          className="liquid-card rounded-xl px-4 py-2 text-sm font-bold text-cyan-700 dark:text-cyan-300 inline-flex items-center gap-2 active:scale-95 transition-transform"
        >
          <Orbit className="h-4 w-4" />
          <span>View in 3D Graph</span>
        </Link>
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

      <div className="liquid-glass rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-full border border-cyan-500/35 bg-cyan-500/15 px-3 py-1 text-xs font-bold uppercase text-cyan-800 dark:text-cyan-200">
                {decision.status.replace("_", " ")}
              </span>
              {decision.isConfidential && (
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <Lock className="h-3.5 w-3.5" />
                  Confidential
                </span>
              )}
              <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                Impact Score: {decision.blastRadiusScore}/100
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {decision.title}
            </h1>
          </div>

          {canManage && (
            <div className="flex items-center gap-2.5">
              {decision.status !== "approved" && (
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => transition("approved")}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-bold text-white dark:text-slate-950 active:scale-95 transition-all"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Approve Decision</span>
                </button>
              )}
              {decision.status !== "reversed" && (
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => transition("reversed")}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500 hover:bg-rose-600 px-4 py-2.5 text-sm font-bold text-white active:scale-95 transition-all"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Undo Decision</span>
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-base text-slate-700 dark:text-slate-200 leading-relaxed">
          {decision.summary}
        </p>

        {decision.aiRecommendation && (
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-3 text-sm text-slate-800 dark:text-cyan-100">
            <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-400 mb-1">
              AI Decision Assessment
            </p>
            <p className="leading-relaxed">{decision.aiRecommendation}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-5 border-t border-slate-200 dark:border-white/10 pt-3.5 text-xs font-mono text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            {dual.utc}
          </span>
          <span className="text-cyan-700 dark:text-cyan-300">{dual.ist}</span>
          <span className="font-sans font-medium">
            Leading Team: {teamMap[decision.ownerTeamId]?.name || decision.ownerTeamId}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Direct Impact
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {hop1.length} teams
            </span>
          </div>
          <div className="space-y-4">
            {hop1.length === 0 ? (
              <p className="text-sm text-slate-500">
                No direct team ripples registered.
              </p>
            ) : (
              hop1.map((node) => (
                <RippleMessageCard
                  key={node.nodeId}
                  node={{
                    ...node,
                    completionPct: computeCompletionPct(node),
                  }}
                  teamName={teamMap[node.targetTeamId]?.name || node.targetTeamId}
                  forceReversed={isDecisionReversed}
                  busy={busyNodeId === node.nodeId}
                  onAcknowledge={handleAcknowledge}
                  onComplete={handleComplete}
                  onToggleTask={handleToggleTask}
                />
              ))
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Downstream Cascade
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {hop2.length} teams
            </span>
          </div>
          <div className="space-y-4">
            {hop2.length === 0 ? (
              <p className="text-sm text-slate-500">
                No downstream team ripples registered.
              </p>
            ) : (
              hop2.map((node) => (
                <RippleMessageCard
                  key={node.nodeId}
                  node={{
                    ...node,
                    completionPct: computeCompletionPct(node),
                  }}
                  teamName={teamMap[node.targetTeamId]?.name || node.targetTeamId}
                  forceReversed={isDecisionReversed}
                  busy={busyNodeId === node.nodeId}
                  onAcknowledge={handleAcknowledge}
                  onComplete={handleComplete}
                  onToggleTask={handleToggleTask}
                />
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
