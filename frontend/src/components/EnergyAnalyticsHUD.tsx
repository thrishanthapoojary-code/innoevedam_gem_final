import { useId } from "react";

interface DualArcTelemetryGaugeProps {
  leftLabel: string;
  leftValue: number;
  leftUnit?: string;
  rightLabel: string;
  rightValue: number;
  rightUnit?: string;
  centerTag?: string;
}

/**
 * Dual-Arc Energy Analytics semicircular telemetry gauge.
 * Left arc: warm amber-gold (#EA8C2A). Right arc: crisp alabaster/graphite.
 */
export function DualArcTelemetryGauge({
  leftLabel,
  leftValue,
  leftUnit = "%",
  rightLabel,
  rightValue,
  rightUnit = "/100",
  centerTag = "LIVE BALANCE",
}: DualArcTelemetryGaugeProps) {
  const uid = useId();
  const clampedLeft = Math.max(0, Math.min(100, leftValue));
  const clampedRight = Math.max(0, Math.min(100, rightValue));

  // Semicircle radius 72, center (100, 92) -> arc length = pi * 72 ~= 226.2
  // Split into left half (180deg -> 93deg) and right half (87deg -> 0deg)
  const r = 72;
  const cx = 100;
  const cy = 92;
  const halfLen = Math.PI * r * 0.47;
  const leftDash = (clampedLeft / 100) * halfLen;
  const rightDash = (clampedRight / 100) * halfLen;

  // Left track: from 180deg (28, 92) to ~94deg (95, 20.2)
  const leftPath = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx - 5} ${cy - r + 0.2}`;
  // Right track: from 0deg (172, 92) to ~86deg (105, 20.2)
  const rightPath = `M ${cx + r} ${cy} A ${r} ${r} 0 0 0 ${cx + 5} ${cy - r + 0.2}`;

  return (
    <div className="space-y-2">
      <div className="relative flex flex-col items-center">
        <svg
          viewBox="0 0 200 108"
          className="w-full max-w-[240px] h-auto overflow-visible"
          aria-label={`${leftLabel} ${clampedLeft}${leftUnit} vs ${rightLabel} ${clampedRight}${rightUnit}`}
        >
          <defs>
            <linearGradient id={`amber-arc-${uid}`} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#D97706" />
              <stop offset="100%" stopColor="#F59E0B" />
            </linearGradient>
          </defs>

          {/* Subtle radial ticks */}
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((tick) => {
            const angle = Math.PI - (tick / 8) * Math.PI;
            const x1 = cx + Math.cos(angle) * (r - 12);
            const y1 = cy - Math.sin(angle) * (r - 12);
            const x2 = cx + Math.cos(angle) * (r - 8);
            const y2 = cy - Math.sin(angle) * (r - 8);
            return (
              <line
                key={tick}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="currentColor"
                className="text-stone-400/35 dark:text-white/15"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            );
          })}

          {/* Track arcs */}
          <path
            d={leftPath}
            fill="none"
            stroke="currentColor"
            className="text-stone-900/10 dark:text-white/10"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d={rightPath}
            fill="none"
            stroke="currentColor"
            className="text-stone-900/10 dark:text-white/10"
            strokeWidth="8"
            strokeLinecap="round"
          />

          {/* Left filled amber-gold arc */}
          <path
            d={leftPath}
            fill="none"
            stroke={`url(#amber-arc-${uid})`}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${leftDash} ${halfLen + 10}`}
            className="transition-all duration-500"
          />

          {/* Right filled alabaster/stone arc */}
          <path
            d={rightPath}
            fill="none"
            stroke="currentColor"
            className="text-stone-700 dark:text-stone-200 transition-all duration-500"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${rightDash} ${halfLen + 10}`}
          />

          {/* Top center divider needle */}
          <line
            x1={cx}
            y1={cy - r - 6}
            x2={cx}
            y2={cy - r + 8}
            stroke="#EA8C2A"
            strokeWidth="1.6"
            strokeLinecap="round"
          />

          {/* Center readout */}
          <text
            x={cx}
            y={cy - 18}
            textAnchor="middle"
            className="fill-stone-500 dark:fill-stone-400 text-[8.5px] font-mono font-semibold uppercase tracking-[0.14em]"
          >
            {centerTag}
          </text>
          <text
            x={cx}
            y={cy + 3}
            textAnchor="middle"
            className="fill-stone-900 dark:fill-white text-[18px] font-mono font-bold tabular-nums"
          >
            {clampedLeft}%
          </text>
        </svg>
      </div>

      {/* Bottom paired figures */}
      <div className="grid grid-cols-2 gap-3 pt-1 border-t border-stone-900/[0.08] dark:border-white/[0.08]">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
            <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
            <span className="truncate">{leftLabel}</span>
          </div>
          <p className="font-mono text-lg font-bold tabular-nums text-stone-900 dark:text-white mt-0.5">
            {clampedLeft}
            <span className="text-xs font-medium text-stone-500 dark:text-stone-400 ml-0.5">
              {leftUnit}
            </span>
          </p>
        </div>

        <div className="text-right">
          <div className="flex items-center justify-end gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
            <span className="truncate">{rightLabel}</span>
            <span className="h-2 w-2 rounded-full bg-stone-700 dark:bg-stone-200 shrink-0" />
          </div>
          <p className="font-mono text-lg font-bold tabular-nums text-stone-900 dark:text-white mt-0.5">
            {clampedRight}
            <span className="text-xs font-medium text-stone-500 dark:text-stone-400 ml-0.5">
              {rightUnit}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

interface MiniDonutRingProps {
  label: string;
  valuePct: number;
  sublabel: string;
  accent?: "amber" | "stone" | "emerald";
}

export function MiniDonutRing({
  label,
  valuePct,
  sublabel,
  accent = "amber",
}: MiniDonutRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(valuePct)));
  const r = 18;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;

  const strokeClass =
    accent === "emerald"
      ? "stroke-emerald-500"
      : accent === "stone"
      ? "stroke-stone-700 dark:stroke-stone-200"
      : "stroke-amber-500";

  return (
    <div className="rounded-xl app-subsurface px-3 py-2.5 flex items-center gap-3">
      <div className="relative h-11 w-11 shrink-0">
        <svg viewBox="0 0 44 44" className="h-11 w-11 -rotate-90">
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            strokeWidth="4"
            className="stroke-stone-900/10 dark:stroke-white/10"
          />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className={`${strokeClass} transition-all duration-500`}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-bold tabular-nums text-stone-900 dark:text-white">
          {clamped}%
        </span>
      </div>

      <div className="min-w-0">
        <p className="text-xs font-semibold text-stone-900 dark:text-white truncate">
          {label}
        </p>
        <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
          {sublabel}
        </p>
      </div>
    </div>
  );
}

interface SparklineRowItem {
  label: string;
  valueText: string;
  series: number[];
  tone?: "amber" | "neutral" | "rose";
}

export function StackedMetricSparklines({
  items,
}: {
  items: SparklineRowItem[];
}) {
  return (
    <div className="divide-y divide-stone-900/[0.07] dark:divide-white/[0.07]">
      {items.map((item) => {
        const pts = item.series.length > 1 ? item.series : [30, 50, 45, 70];
        const max = Math.max(...pts, 1);
        const min = Math.min(...pts, 0);
        const span = Math.max(1, max - min);
        const width = 92;
        const height = 24;

        const coords = pts.map((v, idx) => {
          const x = (idx / (pts.length - 1)) * width;
          const y = height - 3 - ((v - min) / span) * (height - 6);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        const linePoints = coords.join(" ");
        const areaPath = `M 0,${height} L ${coords.join(" L ")} L ${width},${height} Z`;

        const strokeColor =
          item.tone === "rose"
            ? "#E11D48"
            : item.tone === "neutral"
            ? "#A8A29E"
            : "#EA8C2A";
        const fillColor =
          item.tone === "rose"
            ? "rgba(225, 29, 72, 0.14)"
            : item.tone === "neutral"
            ? "rgba(168, 162, 158, 0.16)"
            : "rgba(234, 140, 42, 0.16)";

        return (
          <div
            key={item.label}
            className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2.5"
          >
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 truncate">
                {item.label}
              </p>
              <p className="font-mono text-xs font-semibold tabular-nums text-stone-900 dark:text-stone-100 truncate mt-0.5">
                {item.valueText}
              </p>
            </div>

            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-[92px] h-[24px] shrink-0 overflow-visible"
              aria-hidden="true"
            >
              <path d={areaPath} fill={fillColor} />
              <polyline
                points={linePoints}
                fill="none"
                stroke={strokeColor}
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        );
      })}
    </div>
  );
}

export interface AdminDecisionChartSeriesItem {
  decisionId: string;
  shortLabel: string;
  title: string;
  blastScore: number;
  readinessPct: number;
  status: string;
  blockedCount: number;
  nodeCount: number;
}

/**
 * Distinct Admin Governance Graph Format:
 * Grouped vertical bar columns (Blast Index vs Readiness %) overlaid with a smooth
 * emerald readiness trajectory curve and interactive bar selection.
 */
export function AdminGovernanceBarTrendChart({
  data,
  activeDecisionId,
  onSelectDecision,
  compact = false,
}: {
  data: AdminDecisionChartSeriesItem[];
  activeDecisionId?: string;
  onSelectDecision?: (decisionId: string) => void;
  compact?: boolean;
}) {
  const uid = useId();
  const rows =
    data.length > 0
      ? data
      : [
          {
            decisionId: "baseline",
            shortLabel: "BASE",
            title: "Workspace Baseline",
            blastScore: 68,
            readinessPct: 84,
            status: "approved",
            blockedCount: 0,
            nodeCount: 4,
          },
        ];

  const width = compact ? 290 : 520;
  const height = compact ? 136 : 186;
  const padTop = 14;
  const padBottom = 26;
  const padLeft = 24;
  const padRight = 12;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const slotW = chartW / Math.max(rows.length, 1);
  const barW = Math.max(8, Math.min(compact ? 13 : 20, slotW * 0.28));

  const trendPoints = rows.map((row, idx) => {
    const cx = padLeft + idx * slotW + slotW / 2;
    const cy = padTop + chartH - (row.readinessPct / 100) * chartH;
    return { cx, cy, row };
  });

  const trendPath = trendPoints
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.cx.toFixed(1)} ${pt.cy.toFixed(1)}`)
    .join(" ");

  const avgBlast = Math.round(
    rows.reduce((sum, r) => sum + r.blastScore, 0) / rows.length
  );
  const avgReady = Math.round(
    rows.reduce((sum, r) => sum + r.readinessPct, 0) / rows.length
  );

  return (
    <div className="space-y-2.5" data-testid="admin-governance-chart">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
            Admin Governance Matrix
          </p>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            Blast Columns vs. Readiness Trajectory
          </p>
        </div>
        <div className="flex items-center gap-3 text-[10px] font-mono">
          <span className="inline-flex items-center gap-1 text-stone-700 dark:text-stone-300">
            <span className="h-2 w-2 rounded-sm bg-amber-500" />
            Blast {avgBlast}
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Ready {avgReady}%
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={`Admin governance comparison across ${rows.length} decision streams`}
      >
        <defs>
          <linearGradient id={`admin-blast-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#D97706" stopOpacity="0.65" />
          </linearGradient>
          <linearGradient id={`admin-ready-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0.35" />
          </linearGradient>
        </defs>

        {/* Horizontal calibrated gridlines */}
        {[0, 50, 100].map((tick) => {
          const y = padTop + chartH - (tick / 100) * chartH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="currentColor"
                strokeDasharray={tick === 0 ? undefined : "2 3"}
                className="text-stone-900/10 dark:text-white/10"
                strokeWidth="1"
              />
              <text
                x={padLeft - 4}
                y={y + 3}
                textAnchor="end"
                className="fill-stone-400 dark:fill-stone-500 text-[8px] font-mono tabular-nums"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Grouped bars per decision */}
        {rows.map((row, idx) => {
          const cx = padLeft + idx * slotW + slotW / 2;
          const blastH = Math.max(4, (row.blastScore / 100) * chartH);
          const readyH = Math.max(4, (row.readinessPct / 100) * chartH);
          const isSelected = activeDecisionId === row.decisionId;

          return (
            <g
              key={row.decisionId}
              className={onSelectDecision ? "cursor-pointer" : undefined}
              onClick={() => onSelectDecision?.(row.decisionId)}
            >
              {isSelected && (
                <rect
                  x={cx - barW - 4}
                  y={padTop - 4}
                  width={barW * 2 + 10}
                  height={chartH + 8}
                  rx="6"
                  className="fill-amber-500/10 stroke-amber-500/40"
                  strokeWidth="1"
                />
              )}
              <rect
                x={cx - barW - 1}
                y={padTop + chartH - blastH}
                width={barW}
                height={blastH}
                rx="3"
                fill={`url(#admin-blast-${uid})`}
              />
              <rect
                x={cx + 1}
                y={padTop + chartH - readyH}
                width={barW}
                height={readyH}
                rx="3"
                fill={`url(#admin-ready-${uid})`}
              />
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                className={`text-[8px] font-mono font-semibold ${
                  isSelected
                    ? "fill-amber-600 dark:fill-amber-400"
                    : "fill-stone-500 dark:fill-stone-400"
                }`}
              >
                {row.shortLabel}
              </text>
            </g>
          );
        })}

        {/* Smooth Readiness Trajectory Overlay */}
        {trendPoints.length > 1 && (
          <path
            d={trendPath}
            fill="none"
            stroke="#10B981"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {trendPoints.map((pt) => (
          <circle
            key={`pt-${pt.row.decisionId}`}
            cx={pt.cx}
            cy={pt.cy}
            r="3"
            fill="#10B981"
            stroke="#0C0A09"
            strokeWidth="1.2"
          />
        ))}
      </svg>
    </div>
  );
}

export interface ManagerTeamVelocityItem {
  teamId: string;
  shortCode: string;
  teamName: string;
  color: string;
  completionPct: number;
  dependencyCount: number;
  orderHop: 0 | 1 | 2 | 3;
  blocked: boolean;
  status: string;
}

/**
 * Distinct Manager Graph Format:
 * Horizontal comparative Team Cascade Velocity & Blocker Bar Graph showing
 * 1st-Order / 2nd-Order execution progress and dependency coupling per team.
 */
export function ManagerVelocityChart({
  teams,
  onSelectTeam,
}: {
  teams: ManagerTeamVelocityItem[];
  onSelectTeam?: (teamId: string) => void;
}) {
  const sorted = [...teams].sort((a, b) => {
    if (a.blocked !== b.blocked) return a.blocked ? -1 : 1;
    return a.orderHop - b.orderHop;
  });

  return (
    <div className="space-y-2.5" data-testid="manager-velocity-chart">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
            Manager Cascade Velocity
          </p>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            Execution progress &amp; dependency load per team
          </p>
        </div>
        <span className="font-mono text-[10px] font-semibold text-stone-500 dark:text-stone-400">
          {sorted.filter((t) => t.blocked).length} blocked
        </span>
      </div>

      <div className="space-y-2">
        {sorted.slice(0, 6).map((row) => {
          const hopLabel =
            row.orderHop === 0
              ? "ORG"
              : row.orderHop === 1
              ? "1ST"
              : row.orderHop === 2
              ? "2ND"
              : "LNK";
          return (
            <button
              key={row.teamId}
              type="button"
              onClick={() => onSelectTeam?.(row.teamId)}
              className="w-full text-left group space-y-1 rounded-lg px-1.5 py-1 hover:bg-stone-900/[0.04] dark:hover:bg-white/[0.05] transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: row.color }}
                  />
                  <span className="font-semibold text-stone-800 dark:text-stone-100 truncate">
                    {row.teamName}
                  </span>
                  <span className="font-mono text-[9px] font-bold text-stone-400">
                    {hopLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] tabular-nums">
                  {row.blocked && (
                    <span className="text-rose-600 dark:text-rose-400 font-bold">
                      BLOCKED
                    </span>
                  )}
                  <span className="text-stone-500 dark:text-stone-400">
                    {row.dependencyCount} links
                  </span>
                  <span className="font-bold text-stone-900 dark:text-white">
                    {row.completionPct}%
                  </span>
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-stone-900/10 dark:bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    row.blocked
                      ? "bg-rose-500"
                      : row.completionPct >= 95
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  }`}
                  style={{ width: `${Math.max(8, row.completionPct)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

