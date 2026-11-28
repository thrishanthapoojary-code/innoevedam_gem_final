import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Lock,
  RotateCcw,
  Square,
  UserCheck,
} from "lucide-react";

const STATUS_META = {
  active: {
    label: "Active",
    text: "text-emerald-600 dark:text-emerald-400",
    bar: "bg-emerald-500",
  },
  reversed: {
    label: "Reversed",
    text: "text-rose-600 dark:text-rose-400",
    bar: "bg-rose-500",
  },
  pending: {
    label: "Pending",
    text: "text-amber-600 dark:text-amber-400",
    bar: "bg-amber-500",
  },
  completed: {
    label: "Completed",
    text: "text-amber-700 dark:text-amber-300",
    bar: "bg-amber-500",
  },
};

function formatUtcStamp(rawTimestamp) {
  if (!rawTimestamp) {
    return new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
  }
  const parsed = new Date(rawTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return String(rawTimestamp);
  }
  return parsed.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export default function RippleMessageCard({
  node,
  teamName,
  decisionTitle,
  decisionId,
  forceReversed = false,
  busy = false,
  previewMode = false,
  onAcknowledge,
  onComplete,
  onToggleTask,
}) {
  const [showContext, setShowContext] = useState(false);

  const effectiveStatus = forceReversed
    ? "reversed"
    : node?.status || "pending";
  const statusInfo = STATUS_META[effectiveStatus] || STATUS_META.pending;

  const isNeedToKnow = node?.visibility === "need_to_know";
  const isReversed = effectiveStatus === "reversed";
  const resolvedTeamLabel = teamName || node?.targetTeamId || "Team";
  const resolvedDecisionId = decisionId || node?.decisionId || "";
  const resolvedTitle = decisionTitle || node?.decisionTitle || resolvedTeamLabel;
  const timestampText = formatUtcStamp(node?.updatedAt || node?.createdAt);

  const tasks = Array.isArray(node?.tasks) ? node.tasks : [];
  const doneCount = tasks.filter((t) => t.done).length;
  const completionPct =
    typeof node?.completionPct === "number"
      ? node.completionPct
      : effectiveStatus === "completed"
      ? 100
      : tasks.length > 0
      ? Math.round((doneCount / tasks.length) * 100)
      : 0;

  return (
    <article className="liquid-card liquid-card-interactive rounded-2xl p-5 flex flex-col justify-between gap-4">
      <div className="space-y-4">
        {/* Clean unboxed metadata row */}
        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-1.5 text-stone-500 dark:text-stone-400 min-w-0 truncate">
            <span className="font-semibold text-stone-800 dark:text-stone-200 truncate">
              {resolvedTeamLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {Number(node?.orderHop) === 2 ? "2nd-Order" : "Direct"}
            </span>
            {isNeedToKnow && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 whitespace-nowrap">
                  <Lock className="h-3 w-3 shrink-0" />
                  <span>Scoped</span>
                </span>
              </>
            )}
          </div>

          <span
            className={`font-semibold whitespace-nowrap shrink-0 ${statusInfo.text}`}
          >
            {statusInfo.label}
          </span>
        </div>

        {/* Title */}
        <div>
          {resolvedDecisionId && !previewMode ? (
            <Link
              to={`/decisions/${resolvedDecisionId}`}
              className="group inline-flex items-start gap-1.5 text-[17px] font-semibold text-stone-900 dark:text-white tracking-tight leading-snug hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
            >
              <span>{resolvedTitle}</span>
              <ArrowUpRight className="h-4 w-4 text-stone-400 group-hover:text-amber-500 shrink-0 mt-1 transition-colors" />
            </Link>
          ) : (
            <h3 className="text-[17px] font-semibold text-stone-900 dark:text-white tracking-tight leading-snug">
              {resolvedTitle}
            </h3>
          )}
        </div>

        {/* Telemetry Strip */}
        <div className="grid grid-cols-3 gap-3 py-3 border-y border-stone-900/[0.08] dark:border-white/[0.08]">
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                Progress
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-stone-900 dark:text-white">
                {completionPct}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-stone-900/10 dark:bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${statusInfo.bar}`}
                style={{ width: `${Math.max(4, completionPct)}%` }}
              />
            </div>
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Lead
            </p>
            <p className="text-xs font-semibold text-stone-800 dark:text-stone-200 truncate mt-1">
              {node?.ownerName || "Unassigned"}
            </p>
          </div>

          <div className="min-w-0 text-right">
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Due
            </p>
            <p className="font-mono text-xs font-semibold tabular-nums text-stone-800 dark:text-stone-200 truncate mt-1">
              {node?.dueDate || "—"}
            </p>
          </div>
        </div>

        {/* Blocker callout */}
        {node?.blocked && (
          <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              {node.blockerReason || "Waiting on cross-team sign-off."}
            </span>
          </div>
        )}

        {/* Primary Action or Rollback */}
        {isReversed ? (
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Rollback Plan</span>
            </p>
            <p className="text-sm text-stone-700 dark:text-stone-200 leading-relaxed">
              {node?.reversalStep || "Restore previous configuration."}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <p className="text-sm text-stone-800 dark:text-stone-100 leading-relaxed">
              {node?.actionItem || "Review downstream team impact."}
            </p>

            {tasks.length > 0 && onToggleTask && !node?.isRedacted && (
              <div className="divide-y divide-stone-900/[0.06] dark:divide-white/[0.06] pt-1">
                {tasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    disabled={busy || isReversed}
                    onClick={() => onToggleTask(node.nodeId, task.id)}
                    className="w-full text-left py-2 px-1 -mx-1 rounded-lg hover:bg-stone-900/[0.04] dark:hover:bg-white/[0.04] flex items-center gap-2.5 text-[13px] transition-colors"
                  >
                    {task.done ? (
                      <CheckSquare className="h-4 w-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-stone-400 dark:text-stone-500 shrink-0" />
                    )}
                    <span
                      className={
                        task.done
                          ? "line-through text-stone-400 dark:text-stone-500"
                          : "text-stone-700 dark:text-stone-200"
                      }
                    >
                      {task.label}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Progressive disclosure for Impact Context */}
        {node?.consequence && (
          <div>
            <button
              type="button"
              onClick={() => setShowContext((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 dark:text-stone-400 hover:text-amber-600 dark:hover:text-amber-400 transition-colors"
            >
              <span>
                {node?.isRedacted ? "Scoped summary" : "Impact details"}
              </span>
              {showContext ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {showContext && (
              <p className="mt-2 text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                {node.consequence}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="pt-3 border-t border-stone-900/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3">
        <span className="font-mono text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
          {timestampText}
        </span>

        {!previewMode && !node?.isRedacted && (
          <div className="flex items-center gap-2 shrink-0">
            {effectiveStatus === "completed" ? (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                <span>Completed</span>
              </span>
            ) : effectiveStatus === "reversed" ? null : (
              <>
                {node?.acknowledged ? (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Acknowledged</span>
                  </span>
                ) : (
                  onAcknowledge && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAcknowledge(node.nodeId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-900/10 dark:border-white/15 bg-white/60 dark:bg-white/[0.06] hover:bg-white dark:hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors whitespace-nowrap disabled:opacity-50"
                    >
                      <UserCheck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{busy ? "Saving..." : "Acknowledge"}</span>
                    </button>
                  )
                )}

                {onComplete && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onComplete(node.nodeId)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-stone-950 transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{busy ? "Saving..." : "Complete"}</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
