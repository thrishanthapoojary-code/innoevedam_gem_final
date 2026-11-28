import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  EyeOff,
  GitBranch,
  Loader2,
  Lock,
  RotateCcw,
  ShieldCheck,
  Square,
  UserCheck,
  X,
} from "lucide-react";
import { computeCompletionPct, type DecisionRecord } from "../data/seedData";
import type { SelectedOrbitNode } from "./RippleScene3D";

export interface DrawerFeedback {
  type: "success" | "error";
  message: string;
}

interface NodeInspectorDrawerProps {
  selected: SelectedOrbitNode | null;
  decision: DecisionRecord | null;
  originTeamName: string;
  busyNodeId: string;
  feedback?: DrawerFeedback | null;
  onClose: () => void;
  onToggleTask: (nodeId: string, taskId: string) => void;
  onAcknowledge: (nodeId: string) => void;
  onComplete: (nodeId: string) => void;
}

type InspectorTab = "breakdown" | "privacy" | "playbook";

export default function NodeInspectorDrawer({
  selected,
  decision,
  originTeamName,
  busyNodeId,
  feedback,
  onClose,
  onToggleTask,
  onAcknowledge,
  onComplete,
}: NodeInspectorDrawerProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("breakdown");

  return (
    <AnimatePresence>
      {selected && (
        <motion.aside
          key="node-inspector"
          initial={{ x: 430, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 430, opacity: 0 }}
          transition={{ type: "spring", stiffness: 330, damping: 32 }}
          className="absolute top-4 right-4 bottom-20 w-[416px] max-w-[calc(100vw-300px)] liquid-glass rounded-2xl z-30 flex flex-col overflow-hidden"
        >
          <div className="p-5 border-b border-slate-200 dark:border-white/10 flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="h-11 w-11 rounded-xl flex items-center justify-center font-mono text-sm font-bold text-slate-900 dark:text-white border border-slate-300 dark:border-white/15 shrink-0"
                style={{ backgroundColor: `${selected.team.color}28` }}
              >
                {selected.team.initials}
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                  {selected.team.name}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 truncate">
                  {selected.team.lead} · {selected.team.leadTitle}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {selected.team.headcount} members · SLA {selected.team.sla}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {selected.node ? (
            <>
              <div className="px-5 pt-3.5 pb-3 border-b border-slate-200 dark:border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-cyan-500/15 border border-cyan-500/30 px-3 py-0.5 text-xs font-bold text-cyan-800 dark:text-cyan-300">
                      {selected.node.orderHop === 1
                        ? "1st-Order Direct"
                        : "2nd-Order Downstream"}
                    </span>
                    <span className="rounded-full app-subsurface px-2.5 py-0.5 text-xs font-semibold uppercase text-slate-700 dark:text-slate-200">
                      {selected.node.status}
                    </span>
                  </div>

                  <span className="font-mono text-sm font-bold text-cyan-700 dark:text-cyan-300">
                    {computeCompletionPct(selected.node)}% Ready
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all duration-300"
                    style={{ width: `${computeCompletionPct(selected.node)}%` }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5 rounded-xl app-subsurface p-1">
                  {(
                    [
                      { id: "breakdown", label: "Impact & Tasks" },
                      { id: "privacy", label: "Need-to-Know" },
                      { id: "playbook", label: "Reversal Plan" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`rounded-lg py-2 text-xs font-bold transition-colors ${
                        activeTab === tab.id
                          ? "bg-cyan-500 text-white dark:text-slate-950 shadow-sm"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {activeTab === "breakdown" && (
                  <div className="space-y-4">
                    <div className="rounded-xl app-subsurface p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
                        <GitBranch className="h-3.5 w-3.5" />
                        <span>Upstream Cause Chain</span>
                      </div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-200 leading-relaxed">
                        {selected.node.orderHop === 1
                          ? `${originTeamName} (Decision Core) → ${selected.team.name} (1st-Order Direct Coupling)`
                          : `${originTeamName} (Decision Core) → ${
                              selected.upstreamTeamName || "1st-Order Lead"
                            } → ${selected.team.name} (2nd-Order Cascade)`}
                      </p>
                    </div>

                    {selected.node.blocked && (
                      <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-amber-500 dark:text-amber-300 shrink-0 mt-0.5" />
                        <div className="text-sm">
                          <p className="font-bold text-amber-800 dark:text-amber-200">
                            Blocked Dependency Gate
                          </p>
                          <p className="text-amber-900/85 dark:text-amber-100/90 mt-1 leading-relaxed">
                            {selected.node.blockerReason ||
                              "Waiting on upstream dependency sign-off."}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="rounded-xl app-subsurface p-4 space-y-1.5">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Downstream Operational Consequence
                      </p>
                      <p className="text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed">
                        {selected.node.consequence}
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Owner: {selected.node.ownerName}
                        </span>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          Due {selected.node.dueDate}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {(selected.node.tasks || []).map((task) => {
                          const isBusy = busyNodeId === selected.node?.nodeId;
                          const isReversed =
                            selected.node?.status === "reversed" ||
                            decision?.status === "reversed";
                          return (
                            <button
                              key={task.id}
                              type="button"
                              disabled={
                                Boolean(selected.node?.isRedacted) ||
                                isBusy ||
                                isReversed
                              }
                              onClick={() =>
                                selected.node &&
                                onToggleTask(selected.node.nodeId, task.id)
                              }
                              className="w-full text-left rounded-xl liquid-card p-3.5 flex items-start gap-3 hover:border-cyan-500/50 transition-colors disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="h-4 w-4 text-cyan-500 animate-spin shrink-0 mt-0.5" />
                              ) : task.done ? (
                                <CheckSquare className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                              ) : (
                                <Square className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                              )}
                              <span
                                className={`text-sm leading-relaxed ${
                                  task.done
                                    ? "line-through text-slate-400"
                                    : "text-slate-800 dark:text-slate-100"
                                }`}
                              >
                                {task.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "privacy" && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4 space-y-2">
                      <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                        <Lock className="h-4 w-4" />
                        <span className="text-xs font-bold uppercase tracking-wide">
                          {selected.node.visibility === "need_to_know"
                            ? "Need-to-Know Scope"
                            : "Org-Wide Visibility"}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                        Classification:{" "}
                        <span className="font-semibold">
                          {decision?.classification || "SCOPED TEAM"}
                        </span>
                        . Sensitive figures are restricted to{" "}
                        <span className="font-semibold">
                          {selected.team.name}
                        </span>{" "}
                        and authorized governance leads.
                      </p>
                    </div>

                    <div className="rounded-xl app-subsurface p-4 space-y-2">
                      <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                        <EyeOff className="h-4 w-4 text-amber-500" />
                        <span className="text-xs font-bold uppercase tracking-wide">
                          Redacted Summary Shown to Other Teams
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-amber-200 leading-relaxed">
                        {selected.node.redactedConsequence}
                      </p>
                    </div>
                  </div>
                )}

                {activeTab === "playbook" && (
                  <div className="space-y-4">
                    <div
                      className={`rounded-xl border p-4 space-y-3 ${
                        selected.node.status === "reversed" ||
                        decision?.status === "reversed"
                          ? "border-rose-500/50 bg-rose-500/15"
                          : "app-subsurface"
                      }`}
                    >
                      <div className="flex items-center gap-2 text-rose-600 dark:text-rose-300">
                        <RotateCcw className="h-4 w-4" />
                        <span className="text-xs font-bold uppercase tracking-wide">
                          {selected.node.status === "reversed"
                            ? "Active Reversal Playbook"
                            : "Step-by-Step Reversal Playbook"}
                        </span>
                      </div>

                      <ol className="space-y-3">
                        {(selected.node.reversalPlaybook?.length
                          ? selected.node.reversalPlaybook
                          : [selected.node.reversalStep]
                        ).map((step, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-3 text-sm text-slate-800 dark:text-slate-100 leading-relaxed"
                          >
                            <span className="h-6 w-6 rounded-lg bg-rose-500/15 border border-rose-500/30 font-mono text-xs font-bold text-rose-700 dark:text-rose-200 flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                )}
              </div>

              {feedback && (
                <div
                  role={feedback.type === "error" ? "alert" : "status"}
                  className={`mx-4 mb-2 rounded-xl border px-3 py-2 text-xs font-medium flex items-start gap-2 ${
                    feedback.type === "error"
                      ? "border-rose-500/45 bg-rose-500/15 text-rose-800 dark:text-rose-200"
                      : "border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                  }`}
                >
                  {feedback.type === "error" ? (
                    <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                  )}
                  <span className="min-w-0 break-words leading-snug">
                    {feedback.message}
                  </span>
                </div>
              )}

              {!selected.node.isRedacted && (
                <div className="p-4 border-t border-slate-200 dark:border-white/10 flex items-center gap-2.5 bg-slate-50/90 dark:bg-[#080C14]/90">
                  {selected.node.status === "completed" ? (
                    <div className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-2.5 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>All Gates Completed</span>
                    </div>
                  ) : selected.node.status === "reversed" ||
                    decision?.status === "reversed" ? (
                    <div className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/15 px-4 py-2.5 text-sm font-bold text-rose-700 dark:text-rose-300">
                      <RotateCcw className="h-4 w-4" />
                      <span>Decision Reversed · Rollback Active</span>
                    </div>
                  ) : (
                    <>
                      {selected.node.acknowledged ? (
                        <div className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-2.5 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                          <UserCheck className="h-4 w-4" />
                          <span>Acknowledged</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busyNodeId === selected.node.nodeId}
                          onClick={() =>
                            selected.node && onAcknowledge(selected.node.nodeId)
                          }
                          className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-4 py-2.5 text-sm font-bold text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
                        >
                          {busyNodeId === selected.node.nodeId ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <UserCheck className="h-4 w-4" />
                          )}
                          <span>
                            {busyNodeId === selected.node.nodeId
                              ? "Saving..."
                              : "Acknowledge"}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyNodeId === selected.node.nodeId}
                        onClick={() =>
                          selected.node && onComplete(selected.node.nodeId)
                        }
                        className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white dark:text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        {busyNodeId === selected.node.nodeId ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Check className="h-4 w-4" />
                        )}
                        <span>
                          {busyNodeId === selected.node.nodeId
                            ? "Saving..."
                            : "Mark Complete"}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="p-5 space-y-4">
              <div className="rounded-xl app-subsurface p-4 space-y-2 text-sm">
                <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-500" />
                  <span>
                    {selected.role === "owner"
                      ? "Originating Decision Team"
                      : "Connected Governance Team (Synced)"}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selected.role === "owner"
                    ? `${selected.team.name} authored this decision and dispatches ripple streams across ${selected.team.dependencies.length} coupled teams.`
                    : `${selected.team.name} is tethered to ${
                        selected.upstreamTeamName || "the Decision Core"
                      } with 100% baseline SLA readiness and zero blocking tasks on this decision.`}
                </p>
              </div>
            </div>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
