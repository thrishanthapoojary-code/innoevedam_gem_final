import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  Radio,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Target,
  Users,
} from "lucide-react";
import {
  KineticLiquidItem,
  useKineticSessionSeed,
} from "../components/KineticLiquidMotion";
import RippleScene3D, {
  buildUnifiedTopology,
  type PositionedTeam,
  type SelectedOrbitNode,
} from "../components/RippleScene3D";
import NodeInspectorDrawer, {
  type DrawerFeedback,
} from "../components/NodeInspectorDrawer";
import ActivityTicker from "../components/ActivityTicker";
import {
  AdminGovernanceBarTrendChart,
  DualArcTelemetryGauge,
  ManagerVelocityChart,
  MiniDonutRing,
  StackedMetricSparklines,
} from "../components/EnergyAnalyticsHUD";
import WorkspaceApiStatusCard from "../components/WorkspaceApiStatusCard";
import { apiRequest } from "../lib/api";
import {
  buildAdminDecisionGraphSeries,
  buildManagerTeamVelocitySeries,
  formatFirestoreErrorForUi,
  getRoleCapabilities,
} from "../lib/workspaceRules";
import {
  buildSeedStore,
  computeCompletionPct,
  emitLiveToast,
  type DecisionLifecycle,
  type DecisionRecord,
  type RippleNodeRecord,
  type TeamRecord,
} from "../data/seedData";
import { useAuth } from "../context/AuthContext";

const STATUS_META: Record<
  DecisionLifecycle,
  { label: string; textClass: string; dotClass: string }
> = {
  approved: {
    label: "Approved",
    textClass: "text-emerald-700 dark:text-emerald-400",
    dotClass: "bg-emerald-500",
  },
  pending_approval: {
    label: "Pending",
    textClass: "text-amber-700 dark:text-amber-400",
    dotClass: "bg-amber-500",
  },
  reversed: {
    label: "Reversed",
    textClass: "text-rose-700 dark:text-rose-400",
    dotClass: "bg-rose-500",
  },
  draft: {
    label: "Draft",
    textClass: "text-stone-600 dark:text-stone-300",
    dotClass: "bg-stone-400",
  },
};

const BREAKDOWN_PRESETS: Array<{ label: string; value: number }> = [
  { label: "Orbit", value: 0 },
  { label: "1st-Order", value: 0.38 },
  { label: "2nd-Order", value: 0.72 },
  { label: "Breakdown", value: 1 },
];

function getTeamRowMeta(
  entry: PositionedTeam,
  decisionStatus: DecisionLifecycle | undefined
): {
  statusLabel: string;
  statusTextClass: string;
  barClass: string;
  pct: number;
  sublabel: string;
} {
  const { node, role } = entry;
  if (!node) {
    if (role === "owner") {
      return {
        statusLabel: "Origin",
        statusTextClass: "text-amber-600 dark:text-amber-400",
        barClass: "bg-amber-500",
        pct: 100,
        sublabel: "Decision author",
      };
    }
    return {
      statusLabel: "Synced",
      statusTextClass: "text-emerald-600 dark:text-emerald-400",
      barClass: "bg-emerald-500",
      pct: 100,
      sublabel: `Linked via ${entry.upstreamTeamName || "Core"}`,
    };
  }

  const pct = computeCompletionPct(node);

  if (decisionStatus === "reversed" || node.status === "reversed") {
    return {
      statusLabel: "Rollback",
      statusTextClass: "text-rose-600 dark:text-rose-400",
      barClass: "bg-rose-500",
      pct,
      sublabel: `${node.orderHop === 1 ? "Direct" : "2nd-Order"} · Undo plan`,
    };
  }

  if (node.blocked && node.status !== "completed") {
    return {
      statusLabel: "Blocked",
      statusTextClass: "text-amber-600 dark:text-amber-400",
      barClass: "bg-amber-500",
      pct,
      sublabel: node.blockerReason || "Waiting on dependency gate",
    };
  }

  if (node.status === "completed") {
    return {
      statusLabel: "Synced",
      statusTextClass: "text-emerald-600 dark:text-emerald-400",
      barClass: "bg-emerald-500",
      pct: 100,
      sublabel: `Verified by ${node.ownerName}`,
    };
  }

  return {
    statusLabel: "Action",
    statusTextClass: "text-amber-600 dark:text-amber-400",
    barClass: "bg-amber-500",
    pct,
    sublabel: `${node.orderHop === 1 ? "Direct" : "2nd-Order"} · ${node.slaCountdown}`,
  };
}

export default function CommandCenter() {
  const { profile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryDecisionId = searchParams.get("decision");
  const { seed: kineticSeed, reshuffle } = useKineticSessionSeed();
  const leftRailScrollRef = useRef<HTMLDivElement | null>(null);
  const rightRailScrollRef = useRef<HTMLDivElement | null>(null);
  const cascadeDeckRef = useRef<HTMLElement | null>(null);

  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string>("");
  const [selectedNode, setSelectedNode] = useState<SelectedOrbitNode | null>(
    null
  );

  const [isLeftMinimized, setIsLeftMinimized] = useState<boolean>(false);
  const [isRightMinimized, setIsRightMinimized] = useState<boolean>(false);

  const [showSecondOrder, setShowSecondOrder] = useState<boolean>(true);
  const [breakdownLevel, setBreakdownLevel] = useState<number>(0);
  const [shockwaveTrigger, setShockwaveTrigger] = useState<number>(0);
  const [resetTrigger, setResetTrigger] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(true);
  const [transitioning, setTransitioning] = useState<boolean>(false);
  const [busyNodeId, setBusyNodeId] = useState<string>("");
  const [drawerFeedback, setDrawerFeedback] = useState<DrawerFeedback | null>(
    null
  );

  const roleCaps = useMemo(
    () => getRoleCapabilities(profile?.role),
    [profile?.role]
  );
  const canManageDecisions = roleCaps.canApproveOrReverseDecisions;

  const loadCommandState = useCallback(async () => {
    if (!profile) return;
    try {
      const [teamsRes, decisionsRes] = await Promise.all([
        apiRequest<TeamRecord[]>("/teams", {}, profile).catch(() => []),
        apiRequest<DecisionRecord[]>("/decisions", {}, profile).catch(() => []),
      ]);

      const baseline = buildSeedStore();
      const safeTeams =
        Array.isArray(teamsRes) && teamsRes.length > 0
          ? teamsRes
          : baseline.teams;

      let hydrated = await Promise.all(
        (decisionsRes || []).map(async (d) => {
          if (Array.isArray(d.nodes)) return d;
          try {
            return await apiRequest<DecisionRecord>(
              `/decisions/${d.decisionId}`,
              {},
              profile
            );
          } catch {
            return { ...d, nodes: [] };
          }
        })
      );

      if (hydrated.length === 0) {
        hydrated = baseline.decisions.map((dec) => ({
          ...dec,
          nodes: baseline.nodes.filter((n) => n.decisionId === dec.decisionId),
        }));
      }

      setTeams(safeTeams);
      setDecisions(hydrated);

      setSelectedDecisionId((prev) => {
        if (
          queryDecisionId &&
          hydrated.some((d) => d.decisionId === queryDecisionId)
        ) {
          return queryDecisionId;
        }
        if (prev && hydrated.some((d) => d.decisionId === prev)) {
          return prev;
        }
        return hydrated[0]?.decisionId || "";
      });
    } catch (err) {
      console.error("Failed to load Command Center data:", err);
      const baseline = buildSeedStore();
      setTeams(baseline.teams);
      setDecisions(
        baseline.decisions.map((dec) => ({
          ...dec,
          nodes: baseline.nodes.filter((n) => n.decisionId === dec.decisionId),
        }))
      );
    } finally {
      setLoading(false);
    }
  }, [profile, queryDecisionId]);

  useEffect(() => {
    void loadCommandState();
    const sync = () => void loadCommandState();
    window.addEventListener("ripple-store-updated", sync);
    return () => window.removeEventListener("ripple-store-updated", sync);
  }, [loadCommandState]);

  const activeDecision = useMemo(
    () =>
      decisions.find((d) => d.decisionId === selectedDecisionId) ||
      decisions[0] ||
      null,
    [decisions, selectedDecisionId]
  );

  const topology = useMemo(
    () => buildUnifiedTopology(teams, activeDecision, showSecondOrder),
    [teams, activeDecision, showSecondOrder]
  );

  useEffect(() => {
    if (!selectedNode) return;
    const updatedEntry = topology.entryMap.get(selectedNode.team.teamId);
    if (updatedEntry) {
      setSelectedNode(updatedEntry);
    }
  }, [topology, selectedNode?.team.teamId]);

  useEffect(() => {
    setDrawerFeedback(null);
  }, [selectedNode?.team.teamId, selectedNode?.node?.nodeId]);

  const globalMetrics = useMemo(() => {
    const allNodes = decisions.flatMap((d) => d.nodes || []);
    const activeRipples = allNodes.filter((n) => n.status === "active").length;
    const pendingActions = allNodes.filter(
      (n) => n.status === "pending" || (!n.acknowledged && n.status === "active")
    ).length;
    const blockedHandoffs = allNodes.filter(
      (n) => n.blocked && n.status !== "completed"
    ).length;
    const playbookReady = allNodes.filter((n) =>
      Boolean(n.reversalStep?.trim())
    ).length;
    const readinessPct =
      allNodes.length > 0
        ? Math.round((playbookReady / allNodes.length) * 100)
        : 100;
    return { activeRipples, pendingActions, blockedHandoffs, readinessPct };
  }, [decisions]);

  const activeDecisionExecution = useMemo(() => {
    const nodes = activeDecision?.nodes || [];
    if (nodes.length === 0) {
      return {
        completionPct: 100,
        hop1Pct: 100,
        hop2Pct: 100,
        hop1Count: 0,
        hop2Count: 0,
        blockedCount: 0,
        reversalReadyPct: 100,
      };
    }
    const avgPct = Math.round(
      nodes.reduce((sum, n) => sum + computeCompletionPct(n), 0) / nodes.length
    );
    const hop1 = nodes.filter((n) => n.orderHop === 1);
    const hop2 = nodes.filter((n) => n.orderHop === 2);
    const hop1Pct =
      hop1.length > 0
        ? Math.round(
            hop1.reduce((s, n) => s + computeCompletionPct(n), 0) / hop1.length
          )
        : 100;
    const hop2Pct =
      hop2.length > 0
        ? Math.round(
            hop2.reduce((s, n) => s + computeCompletionPct(n), 0) / hop2.length
          )
        : 100;
    const blockedCount = nodes.filter(
      (n) => n.blocked && n.status !== "completed"
    ).length;
    const reversalReady = nodes.filter(
      (n) =>
        (n.reversalPlaybook?.length || 0) > 0 || Boolean(n.reversalStep?.trim())
    ).length;
    const reversalReadyPct = Math.round((reversalReady / nodes.length) * 100);

    return {
      completionPct: avgPct,
      hop1Pct,
      hop2Pct,
      hop1Count: hop1.length,
      hop2Count: hop2.length,
      blockedCount,
      reversalReadyPct,
    };
  }, [activeDecision]);

  const sortedTeamEntries = useMemo(() => {
    const weight = (r: PositionedTeam["role"]) =>
      r === "hop1" ? 0 : r === "hop2" ? 1 : r === "owner" ? 2 : 3;
    return [...topology.entries].sort((a, b) => weight(a.role) - weight(b.role));
  }, [topology.entries]);

  const adminGraphSeries = useMemo(
    () => buildAdminDecisionGraphSeries(decisions),
    [decisions]
  );

  const managerVelocitySeries = useMemo(
    () => buildManagerTeamVelocitySeries(teams, activeDecision),
    [teams, activeDecision]
  );

  const handleDecisionSwitch = (id: string) => {
    setSelectedDecisionId(id);
    setSelectedNode(null);
    setSearchParams({ decision: id });
  };

  const patchNodeInState = useCallback((updatedNode: RippleNodeRecord) => {
    setDecisions((prev) =>
      prev.map((d) =>
        d.decisionId === updatedNode.decisionId
          ? {
              ...d,
              nodes: (d.nodes || []).map((n) =>
                n.nodeId === updatedNode.nodeId ? { ...n, ...updatedNode } : n
              ),
            }
          : d
      )
    );
  }, []);

  const handleTransitionStatus = async (target: "approved" | "reversed") => {
    if (!activeDecision || !canManageDecisions) return;
    setTransitioning(true);
    try {
      const updated = await apiRequest<DecisionRecord>(
        `/decisions/${activeDecision.decisionId}/status`,
        {
          method: "POST",
          body: JSON.stringify({ status: target }),
        },
        profile
      );
      setDecisions((prev) =>
        prev.map((d) =>
          d.decisionId === updated.decisionId ? { ...d, ...updated } : d
        )
      );
      setShockwaveTrigger((c) => c + 1);
      emitLiveToast({
        teamName: target === "approved" ? "Decision Approved" : "Decision Reversed",
        teamColor: target === "approved" ? "#10B981" : "#F43F5E",
        message:
          target === "approved"
            ? `Approved '${activeDecision.title}' and activated downstream team tasks.`
            : `Reversed '${activeDecision.title}' and activated rollback playbooks.`,
        relativeTime: "just now",
        severity: target === "approved" ? "emerald" : "amber",
      });
    } catch (err: any) {
      emitLiveToast({
        teamName: "Update Failed",
        teamColor: "#F43F5E",
        message: formatFirestoreErrorForUi(err, "Failed to update decision status."),
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setTransitioning(false);
    }
  };

  const handleSimulateShockwave = () => {
    setShockwaveTrigger((c) => c + 1);
    if (activeDecision) {
      emitLiveToast({
        teamName: "Decision Core",
        teamColor: "#EA8C2A",
        message: `Propagated live ripple pulse across all ${teams.length} tethered team nodes.`,
        relativeTime: "live",
        severity: "cyan",
      });
    }
  };

  const handleToggleTask = async (nodeId: string, taskId: string) => {
    setBusyNodeId(nodeId);
    setDrawerFeedback(null);
    try {
      const updatedNode = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/tasks/${taskId}`,
        { method: "PATCH" },
        profile
      );
      if (updatedNode?.nodeId) {
        patchNodeInState(updatedNode);
      }
      await loadCommandState();
      const toggled = updatedNode?.tasks?.find((t) => t.id === taskId);
      const teamLabel = teamMap[updatedNode?.targetTeamId || ""]?.name || "Team";
      const msg = toggled
        ? `${toggled.done ? "Completed" : "Reopened"} "${toggled.label}" (${teamLabel}).`
        : `Updated task checklist for ${teamLabel}.`;
      setDrawerFeedback({ type: "success", message: msg });
      if (updatedNode?.status === "completed") {
        setShockwaveTrigger((c) => c + 1);
      }
      emitLiveToast({
        teamName: teamLabel,
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch (err: any) {
      const errMsg = formatFirestoreErrorForUi(err, "Failed to save checklist item.");
      setDrawerFeedback({ type: "error", message: errMsg });
      emitLiveToast({
        teamName: "Task Save Failed",
        teamColor: "#F43F5E",
        message: errMsg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyNodeId("");
    }
  };

  const handleAcknowledge = async (nodeId: string) => {
    setBusyNodeId(nodeId);
    setDrawerFeedback(null);
    try {
      const updatedNode = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/acknowledge`,
        { method: "PATCH" },
        profile
      );
      if (updatedNode?.nodeId) {
        patchNodeInState(updatedNode);
      }
      await loadCommandState();
      setShockwaveTrigger((c) => c + 1);
      const teamLabel = teamMap[updatedNode?.targetTeamId || ""]?.name || "Team";
      const msg = `Acknowledged ripple handoff for ${teamLabel} and notified leadership.`;
      setDrawerFeedback({ type: "success", message: msg });
      emitLiveToast({
        teamName: `${teamLabel} · Acknowledged`,
        teamColor: "#06B6D4",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch (err: any) {
      const errMsg = formatFirestoreErrorForUi(err, "Failed to acknowledge ripple.");
      setDrawerFeedback({ type: "error", message: errMsg });
      emitLiveToast({
        teamName: "Acknowledge Failed",
        teamColor: "#F43F5E",
        message: errMsg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyNodeId("");
    }
  };

  const handleComplete = async (nodeId: string) => {
    setBusyNodeId(nodeId);
    setDrawerFeedback(null);
    try {
      const updatedNode = await apiRequest<RippleNodeRecord>(
        `/ripples/${nodeId}/complete`,
        { method: "PATCH" },
        profile
      );
      if (updatedNode?.nodeId) {
        patchNodeInState(updatedNode);
      }
      await loadCommandState();
      setShockwaveTrigger((c) => c + 1);
      const teamLabel = teamMap[updatedNode?.targetTeamId || ""]?.name || "Team";
      const msg = `Marked all ripple gates complete for ${teamLabel} and notified leadership.`;
      setDrawerFeedback({ type: "success", message: msg });
      emitLiveToast({
        teamName: `${teamLabel} · Completed`,
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch (err: any) {
      const errMsg = formatFirestoreErrorForUi(err, "Failed to complete ripple.");
      setDrawerFeedback({ type: "error", message: errMsg });
      emitLiveToast({
        teamName: "Complete Failed",
        teamColor: "#F43F5E",
        message: errMsg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyNodeId("");
    }
  };

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.teamId, t])),
    [teams]
  );

  if (loading) {
    return (
      <div className="h-full w-full flex items-center justify-center obsidian-canvas-bg text-sm font-medium text-stone-500 dark:text-stone-400">
        Loading Decision Command Center...
      </div>
    );
  }

  const activeMeta = activeDecision
    ? STATUS_META[activeDecision.status] || STATUS_META.draft
    : STATUS_META.draft;

  const originTeamName =
    teamMap[activeDecision?.ownerTeamId || ""]?.name || "Executive Charter";

  return (
    <div className="w-full min-h-full obsidian-canvas-bg">
      {/* Full-Viewport 3D Command Stage (3D structure strictly untouched) */}
      <section className="relative h-screen min-h-[680px] w-full overflow-hidden">
        <div className="absolute inset-0 z-0">
          <RippleScene3D
            teams={teams}
            decision={activeDecision}
            selectedTeamId={selectedNode?.team.teamId || ""}
            userTeamId={profile?.teamId}
            onSelectNode={setSelectedNode}
            showSecondOrder={showSecondOrder}
            explodeView={breakdownLevel >= 0.98}
            breakdownLevel={breakdownLevel}
            shockwaveTrigger={shockwaveTrigger}
            resetTrigger={resetTrigger}
          />
        </div>

        {/* Top Energy Analytics Telemetry Bar + Live API Engine Status */}
        <div className="pointer-events-none absolute top-4 left-4 right-4 z-20 flex flex-wrap items-start justify-between gap-3">
          <KineticLiquidItem
            index={0}
            sessionSeed={kineticSeed}
            scatterIntensity={0.85}
            scrollDisperse={false}
            className="pointer-events-auto"
          >
            <div className="liquid-glass liquid-sheen rounded-2xl px-4 py-2.5 flex flex-wrap items-center divide-x divide-stone-900/10 dark:divide-white/10">
              {[
                {
                  label: "Teams Active",
                  value: globalMetrics.activeRipples,
                  tone: "text-amber-600 dark:text-amber-400",
                },
                {
                  label: "Pending",
                  value: globalMetrics.pendingActions,
                  tone: "text-stone-900 dark:text-white",
                },
                {
                  label: "Blocked",
                  value: globalMetrics.blockedHandoffs,
                  tone:
                    globalMetrics.blockedHandoffs > 0
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-emerald-600 dark:text-emerald-400",
                },
                {
                  label: "Undo Ready",
                  value: `${globalMetrics.readinessPct}%`,
                  tone: "text-emerald-600 dark:text-emerald-400",
                },
              ].map((stat, i) => (
                <div
                  key={stat.label}
                  className={`${i === 0 ? "pr-4" : "px-4"} last:pr-0`}
                >
                  <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 whitespace-nowrap">
                    {stat.label}
                  </p>
                  <p
                    className={`font-mono text-xl font-bold tabular-nums leading-tight ${stat.tone}`}
                  >
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>
          </KineticLiquidItem>

          <div className="pointer-events-auto flex items-center gap-3">
            <KineticLiquidItem
              index={1}
              sessionSeed={kineticSeed}
              scatterIntensity={0.85}
              scrollDisperse={false}
            >
              <WorkspaceApiStatusCard
                profile={profile}
                teams={teams}
                activeDecisionCount={decisions.length}
                compact
              />
            </KineticLiquidItem>

            <KineticLiquidItem
              index={2}
              sessionSeed={kineticSeed}
              scatterIntensity={0.85}
              scrollDisperse={false}
              className="hidden 2xl:block"
            >
              <ActivityTicker />
            </KineticLiquidItem>
          </div>
        </div>

      {/* Left Collapsible Energy Analytics Rail */}
      <AnimatePresence mode="wait">
        {isLeftMinimized ? (
          <motion.div
            key="left-minimized"
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -20, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute top-[86px] left-4 z-20 liquid-glass rounded-2xl p-3.5 w-[296px] space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${activeMeta.dotClass}`}
                />
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                  Decision Streams
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsLeftMinimized(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 transition-colors"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Open</span>
              </button>
            </div>

            {activeDecision && (
              <p className="text-sm font-semibold text-stone-900 dark:text-white truncate">
                {activeDecision.title}
              </p>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="left-expanded"
            initial={{ x: -20, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -20, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="absolute top-[86px] left-4 bottom-20 w-[348px] z-20"
          >
            <KineticLiquidItem
              index={2}
              sessionSeed={kineticSeed}
              scatterIntensity={1.05}
              scrollDisperse={false}
              className="h-full w-full"
            >
              <div className="h-full w-full liquid-glass liquid-sheen rounded-2xl flex flex-col overflow-hidden">
                <div className="px-4 py-3.5 border-b border-stone-900/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-stone-900 dark:text-white">
                      Decision Streams ({decisions.length})
                    </h2>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                      Blast telemetry &amp; readiness balance
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {canManageDecisions && (
                      <Link
                        to="/decisions/new"
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-400 px-2.5 py-1.5 text-xs font-bold text-stone-950 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>New</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => setIsLeftMinimized(true)}
                      title="Minimize Decision Rail"
                      className="rounded-lg app-subsurface p-1.5 text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white transition-colors"
                    >
                      <Minimize2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div
                  ref={leftRailScrollRef}
                  className="flex-1 overflow-y-auto p-3.5 space-y-4"
                >
                  {/* Role-Differentiated Primary Graph: Admin Column+Trend vs Manager Velocity vs Member Dual-Arc */}
                  {activeDecision && (
                    <KineticLiquidItem
                      index={10}
                      sessionSeed={kineticSeed}
                      scatterIntensity={0.85}
                      scrollDisperse
                      scrollStrength={0.6}
                      scrollContainerRef={leftRailScrollRef}
                    >
                      <div className="rounded-2xl app-subsurface p-3.5">
                        {roleCaps.graphFormat === "admin_governance_bar_trend" ? (
                          <AdminGovernanceBarTrendChart
                            data={adminGraphSeries}
                            activeDecisionId={activeDecision.decisionId}
                            onSelectDecision={handleDecisionSwitch}
                            compact
                          />
                        ) : roleCaps.graphFormat === "manager_velocity_matrix" ? (
                          <ManagerVelocityChart
                            teams={managerVelocitySeries}
                            onSelectTeam={(tid) => {
                              const found = topology.entryMap.get(tid);
                              if (found) setSelectedNode(found);
                            }}
                          />
                        ) : (
                          <DualArcTelemetryGauge
                            leftLabel="Execution Ready"
                            leftValue={activeDecisionExecution.completionPct}
                            leftUnit="%"
                            rightLabel="Blast Index"
                            rightValue={activeDecision.blastRadiusScore}
                            rightUnit="/100"
                            centerTag="RIPPLE BALANCE"
                          />
                        )}
                      </div>
                    </KineticLiquidItem>
                  )}

                  {/* Decision Stream Selector List (clean hairline dividers) */}
                  <div className="space-y-1.5">
                    {decisions.map((d, idx) => {
                      const selected = d.decisionId === activeDecision?.decisionId;
                      const meta = STATUS_META[d.status] || STATUS_META.draft;
                      return (
                        <KineticLiquidItem
                          key={d.decisionId}
                          index={12 + idx}
                          sessionSeed={kineticSeed}
                          scatterIntensity={0.85}
                          scrollDisperse
                          scrollStrength={0.65}
                          scrollContainerRef={leftRailScrollRef}
                        >
                          <button
                            type="button"
                            onClick={() => handleDecisionSwitch(d.decisionId)}
                            className={`w-full text-left rounded-xl p-3 border transition-all space-y-1.5 ${
                              selected
                                ? "bg-amber-500/15 border-amber-500/55"
                                : "app-subsurface border-transparent hover:border-stone-400/25 dark:hover:border-white/15"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                                />
                                {meta.label}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-stone-500 dark:text-stone-400">
                                {d.blastRadiusScore}/100
                              </span>
                            </div>

                            <p className="text-[13px] font-semibold text-stone-900 dark:text-white leading-snug">
                              {d.title}
                            </p>

                            <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                              <span className="truncate">
                                {teamMap[d.ownerTeamId]?.name || d.ownerTeamId}
                              </span>
                              <span className="inline-flex items-center gap-1 shrink-0">
                                <Users className="h-3 w-3" />
                                {d.affectedHeadcount}
                              </span>
                            </div>
                          </button>
                        </KineticLiquidItem>
                      );
                    })}
                  </div>

              {/* Stacked Area Sparklines */}
              {activeDecision && (
                <div className="rounded-2xl app-subsurface p-3.5">
                  <StackedMetricSparklines
                    items={[
                      {
                        label: "Financial Scope",
                        valueText: activeDecision.financialExposure,
                        series: [
                          28,
                          42,
                          39,
                          56,
                          61,
                          activeDecision.blastRadiusScore,
                        ],
                        tone: "amber",
                      },
                      {
                        label: "SLA Ceiling",
                        valueText: activeDecision.slaExposure,
                        series: [
                          72,
                          74,
                          70,
                          78,
                          84,
                          activeDecisionExecution.reversalReadyPct,
                        ],
                        tone: "neutral",
                      },
                      {
                        label: "Blocked Handoffs",
                        valueText: `${activeDecisionExecution.blockedCount} active`,
                        series: [
                          18,
                          24,
                          14,
                          28,
                          16,
                          activeDecisionExecution.blockedCount * 22 + 12,
                        ],
                        tone:
                          activeDecisionExecution.blockedCount > 0
                            ? "rose"
                            : "neutral",
                      },
                    ]}
                  />
                </div>
              )}
            </div>

            {activeDecision && (
              <div className="p-3.5 border-t border-stone-900/[0.08] dark:border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {activeDecision.isConfidential
                        ? "Confidential"
                        : "Shared Scope"}
                    </span>
                  </span>
                  <Link
                    to={`/decisions/${activeDecision.decisionId}`}
                    className="inline-flex items-center gap-1 font-semibold text-stone-800 dark:text-stone-200 hover:text-amber-500 transition-colors shrink-0"
                  >
                    <span>Details</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {canManageDecisions && (
                  <div className="grid grid-cols-2 gap-2">
                    {activeDecision.status !== "approved" && (
                      <button
                        type="button"
                        disabled={transitioning}
                        onClick={() => handleTransitionStatus("approved")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-2 text-xs font-bold text-stone-950 disabled:opacity-50 transition-colors"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Approve</span>
                      </button>
                    )}

                    {activeDecision.status !== "reversed" && (
                      <button
                        type="button"
                        disabled={transitioning}
                        onClick={() => handleTransitionStatus("reversed")}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/90 hover:bg-rose-500 px-3 py-2 text-xs font-bold text-white disabled:opacity-50 transition-colors ${
                          activeDecision.status === "approved" ? "col-span-2" : ""
                        }`}
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>Undo Decision</span>
                      </button>
                    )}
                  </div>
                )}
                  </div>
                )}
              </div>
            </KineticLiquidItem>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Right Collapsible Team Telemetry Rail */}
      {!selectedNode && (
        <AnimatePresence mode="wait">
          {isRightMinimized ? (
            <motion.div
              key="right-minimized"
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 20, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute top-[86px] right-4 z-20 liquid-glass rounded-2xl p-3.5 w-[264px] flex items-center justify-between gap-2"
            >
              <span className="font-mono text-xs font-semibold text-stone-600 dark:text-stone-300">
                {teams.length} Teams Tethered
              </span>
              <button
                type="button"
                onClick={() => setIsRightMinimized(false)}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 transition-colors"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Open</span>
              </button>
            </motion.div>
          ) : (
            <motion.aside
              key="right-breakdown"
              initial={{ x: 20, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 20, opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="hidden xl:block absolute top-[86px] right-4 bottom-20 w-[336px] z-20"
            >
              <KineticLiquidItem
                index={3}
                sessionSeed={kineticSeed}
                scatterIntensity={1.05}
                scrollDisperse={false}
                className="h-full w-full"
              >
                <div className="h-full w-full liquid-glass liquid-sheen rounded-2xl flex flex-col overflow-hidden">
                  <div className="px-4 py-3.5 border-b border-stone-900/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-stone-900 dark:text-white">
                        Team Cascade ({teams.length})
                      </h2>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                        Select any team node to inspect checklist
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsRightMinimized(true)}
                      title="Minimize Team Rail"
                      className="rounded-lg app-subsurface p-1.5 text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white transition-colors shrink-0"
                    >
                      <Minimize2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-3.5 pb-2 grid grid-cols-2 gap-2.5">
                    <MiniDonutRing
                      label="1st-Order"
                      valuePct={activeDecisionExecution.hop1Pct}
                      sublabel={`${activeDecisionExecution.hop1Count} direct`}
                      accent="amber"
                    />
                    <MiniDonutRing
                      label="2nd-Order"
                      valuePct={activeDecisionExecution.hop2Pct}
                      sublabel={`${activeDecisionExecution.hop2Count} cascade`}
                      accent="stone"
                    />
                  </div>

                  <div
                    ref={rightRailScrollRef}
                    className="flex-1 overflow-y-auto px-3.5 pb-3.5 divide-y divide-stone-900/[0.07] dark:divide-white/[0.07]"
                  >
                    {sortedTeamEntries.map((entry, idx) => {
                      const row = getTeamRowMeta(entry, activeDecision?.status);
                      return (
                        <KineticLiquidItem
                          key={entry.team.teamId}
                          index={25 + idx}
                          sessionSeed={kineticSeed}
                          scatterIntensity={0.75}
                          scrollDisperse
                          scrollStrength={0.55}
                          scrollContainerRef={rightRailScrollRef}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedNode(entry)}
                            className="w-full text-left py-2.5 px-1.5 -mx-1.5 rounded-xl hover:bg-stone-900/[0.04] dark:hover:bg-white/[0.04] transition-colors space-y-1.5 group"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: entry.team.color }}
                                />
                                <span className="text-[13px] font-semibold text-stone-900 dark:text-white truncate">
                                  {entry.team.name}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`text-[11px] font-semibold ${row.statusTextClass}`}
                                >
                                  {row.statusLabel}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-stone-400 group-hover:text-amber-500 transition-colors" />
                              </div>
                            </div>

                            <div className="w-full h-1 rounded-full bg-stone-900/10 dark:bg-white/10 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${row.barClass} transition-all duration-300`}
                                style={{ width: `${Math.max(4, row.pct)}%` }}
                              />
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                              <span className="truncate">{row.sublabel}</span>
                              <span className="font-mono font-semibold tabular-nums text-stone-700 dark:text-stone-300 shrink-0">
                                {row.pct}%
                              </span>
                            </div>
                          </button>
                        </KineticLiquidItem>
                      );
                    })}
                  </div>
                </div>
              </KineticLiquidItem>
            </motion.aside>
          )}
        </AnimatePresence>
      )}

      {/* Bottom Smoked Liquid Glass 3D Orbit Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100vw-2rem)]">
        <KineticLiquidItem
          index={4}
          sessionSeed={kineticSeed}
          scatterIntensity={0.8}
          scrollDisperse={false}
        >
          <div className="liquid-glass liquid-sheen rounded-full px-3 py-1.5 flex flex-wrap items-center justify-center gap-1.5">
            <div className="hidden md:flex items-center gap-1 pr-2 border-r border-stone-900/10 dark:border-white/10">
              <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 mr-1" />
              {BREAKDOWN_PRESETS.map((preset) => {
                const active = Math.abs(breakdownLevel - preset.value) < 0.14;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setBreakdownLevel(preset.value)}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-amber-500 text-stone-950 font-bold"
                        : "text-stone-600 dark:text-stone-300 hover:bg-stone-900/5 dark:hover:bg-white/10"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedNode(null);
                setBreakdownLevel(0);
                setResetTrigger((c) => c + 1);
                emitLiveToast({
                  teamName: "3D Stage",
                  teamColor: "#06B6D4",
                  message: "Reset 3D camera orbit and decision breakdown view.",
                  relativeTime: "just now",
                  severity: "cyan",
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-900/5 dark:hover:bg-white/10 transition-colors"
            >
              <Target className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={() => {
                reshuffle();
                emitLiveToast({
                  teamName: "Liquid Glass",
                  teamColor: "#F59E0B",
                  message: "Reshuffled Command Center cards and telemetry tiles.",
                  relativeTime: "just now",
                  severity: "amber",
                });
              }}
              title="Replay randomized scatter-to-align entrance"
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-900/5 dark:hover:bg-white/10 transition-colors"
            >
              <Shuffle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Reshuffle</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setShowSecondOrder((v) => {
                  const next = !v;
                  emitLiveToast({
                    teamName: "Cascade Layers",
                    teamColor: "#06B6D4",
                    message: next
                      ? "Showing 2nd-order downstream team arteries."
                      : "Hidden 2nd-order downstream team arteries.",
                    relativeTime: "just now",
                    severity: "cyan",
                  });
                  return next;
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                showSecondOrder
                  ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35"
                  : "text-stone-600 dark:text-stone-400 hover:bg-stone-900/5 dark:hover:bg-white/10"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>2nd-Order: {showSecondOrder ? "On" : "Off"}</span>
            </button>

            <button
              type="button"
              onClick={handleSimulateShockwave}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-stone-950 transition-colors"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Send Pulse</span>
            </button>

            <button
              type="button"
              onClick={() =>
                cascadeDeckRef.current?.scrollIntoView({ behavior: "smooth" })
              }
              title="Scroll to Liquid Glass Cascade Deck"
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-900/5 dark:hover:bg-white/10 transition-colors"
            >
              <span>Deck</span>
              <ChevronDown className="h-3.5 w-3.5 text-amber-500" />
            </button>
          </div>
        </KineticLiquidItem>
      </div>
      </section>

      {/* Scroll-Reactive Liquid Glass Cascade Deck (aligns in center, disperses along scroll) */}
      <section
        ref={cascadeDeckRef}
        className="max-w-[1380px] mx-auto px-5 sm:px-8 py-12 space-y-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-900/10 dark:border-white/10 pb-4">
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-amber-600 dark:text-amber-400">
              Live Cascade Deck · Scroll to Align &amp; Disperse
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
              {activeDecision ? activeDecision.title : "Decision Ripple Matrix"}
            </h2>
          </div>

          <button
            type="button"
            onClick={reshuffle}
            className="liquid-card liquid-card-interactive rounded-xl px-3.5 py-2 text-xs font-semibold text-stone-800 dark:text-stone-200 inline-flex items-center gap-1.5"
          >
            <Shuffle className="h-3.5 w-3.5 text-amber-500" />
            <span>Reshuffle Cards</span>
          </button>
        </div>

        {/* Universal User Scope + Live API Status Card + Role-Specific Graph Spotlight */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <KineticLiquidItem
            index={36}
            sessionSeed={kineticSeed}
            scatterIntensity={1.0}
            scrollDisperse
            scrollStrength={0.85}
            className="xl:col-span-7"
          >
            <WorkspaceApiStatusCard
              profile={profile}
              teams={teams}
              activeDecisionCount={decisions.length}
            />
          </KineticLiquidItem>

          <KineticLiquidItem
            index={37}
            sessionSeed={kineticSeed}
            scatterIntensity={1.0}
            scrollDisperse
            scrollStrength={0.85}
            className="xl:col-span-5"
          >
            <div className="liquid-card liquid-sheen rounded-2xl p-5 h-full">
              {roleCaps.graphFormat === "admin_governance_bar_trend" ? (
                <AdminGovernanceBarTrendChart
                  data={adminGraphSeries}
                  activeDecisionId={activeDecision?.decisionId}
                  onSelectDecision={handleDecisionSwitch}
                />
              ) : roleCaps.graphFormat === "manager_velocity_matrix" ? (
                <ManagerVelocityChart
                  teams={managerVelocitySeries}
                  onSelectTeam={(tid) => {
                    const found = topology.entryMap.get(tid);
                    if (found) setSelectedNode(found);
                  }}
                />
              ) : (
                activeDecision && (
                  <DualArcTelemetryGauge
                    leftLabel="Execution Ready"
                    leftValue={activeDecisionExecution.completionPct}
                    leftUnit="%"
                    rightLabel="Blast Index"
                    rightValue={activeDecision.blastRadiusScore}
                    rightUnit="/100"
                    centerTag="TEAM RIPPLE GAUGE"
                  />
                )
              )}
            </div>
          </KineticLiquidItem>
        </div>

        {/* Team Cascade Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {sortedTeamEntries.map((entry, idx) => {
            const row = getTeamRowMeta(entry, activeDecision?.status);
            return (
              <KineticLiquidItem
                key={`deck-team-${entry.team.teamId}`}
                index={40 + idx}
                sessionSeed={kineticSeed}
                scatterIntensity={1.25}
                scrollDisperse
                scrollStrength={1.0}
              >
                <button
                  type="button"
                  onClick={() => setSelectedNode(entry)}
                  className="w-full h-full text-left liquid-card liquid-card-interactive liquid-sheen rounded-2xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.team.color }}
                        />
                        <span className="text-sm font-bold text-stone-900 dark:text-white truncate">
                          {entry.team.name}
                        </span>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold shrink-0 ${row.statusTextClass}`}
                      >
                        {row.statusLabel}
                      </span>
                    </div>

                    <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed line-clamp-2">
                      {entry.node?.actionItem ||
                        `Lead: ${entry.team.lead} · ${row.sublabel}`}
                    </p>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-stone-900/[0.08] dark:border-white/[0.08]">
                    <div className="w-full h-1.5 rounded-full bg-stone-900/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.barClass} transition-all duration-300`}
                        style={{ width: `${Math.max(4, row.pct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                      <span className="truncate">{row.sublabel}</span>
                      <span className="font-mono font-bold tabular-nums text-stone-800 dark:text-stone-200">
                        {row.pct}%
                      </span>
                    </div>
                  </div>
                </button>
              </KineticLiquidItem>
            );
          })}
        </div>

        {/* All Decision Streams Overview */}
        <div className="space-y-4 pt-4">
          <h3 className="text-sm font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
            Workspace Decision Streams ({decisions.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {decisions.map((d, idx) => {
              const meta = STATUS_META[d.status] || STATUS_META.draft;
              const isSelected = d.decisionId === activeDecision?.decisionId;
              return (
                <KineticLiquidItem
                  key={`deck-dec-${d.decisionId}`}
                  index={70 + idx}
                  sessionSeed={kineticSeed}
                  scatterIntensity={1.2}
                  scrollDisperse
                  scrollStrength={0.95}
                >
                  <div
                    className={`liquid-card liquid-sheen rounded-2xl p-5 flex flex-col justify-between gap-4 h-full border ${
                      isSelected
                        ? "border-amber-500/55"
                        : "border-transparent"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                          />
                          {meta.label}
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-stone-500 dark:text-stone-400">
                          Blast {d.blastRadiusScore}/100 · {d.affectedHeadcount} staff
                        </span>
                      </div>
                      <h4 className="text-base font-bold text-stone-900 dark:text-white leading-snug">
                        {d.title}
                      </h4>
                      <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed line-clamp-2">
                        {d.summary}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-stone-900/[0.08] dark:border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => {
                          handleDecisionSwitch(d.decisionId);
                          const mainEl = document.querySelector("main");
                          mainEl?.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline"
                      >
                        Focus in 3D Stage
                      </button>
                      <Link
                        to={`/decisions/${d.decisionId}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:text-amber-500 transition-colors"
                      >
                        <span>Open Details</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                </KineticLiquidItem>
              );
            })}
          </div>
        </div>
      </section>

      <NodeInspectorDrawer
        selected={selectedNode}
        decision={activeDecision}
        originTeamName={originTeamName}
        busyNodeId={busyNodeId}
        feedback={drawerFeedback}
        onClose={() => setSelectedNode(null)}
        onToggleTask={handleToggleTask}
        onAcknowledge={handleAcknowledge}
        onComplete={handleComplete}
      />
    </div>
  );
}
