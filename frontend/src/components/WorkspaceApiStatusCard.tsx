import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  Cpu,
  Database,
  Shield,
  Sliders,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import {
  GEMINI_API_MODE_OPTIONS,
  GEMINI_MODEL_OPTIONS,
  getRoleCapabilities,
  type WorkspaceRole,
} from "../lib/workspaceRules";
import type { TeamRecord, WorkspaceUser } from "../data/seedData";

export interface LiveApiStatusPayload {
  configured: boolean;
  source?: string;
  model?: string;
  geminiModel?: string;
  geminiApiMode?: string;
  thinkingLevel?: string;
  billingTier?: "free" | "paid";
  freeFallbackModels?: string[];
  updated_at?: string;
}

interface WorkspaceApiStatusCardProps {
  profile: WorkspaceUser | null;
  teams: TeamRecord[];
  activeDecisionCount?: number;
  compact?: boolean;
}

export default function WorkspaceApiStatusCard({
  profile,
  teams,
  activeDecisionCount = 0,
  compact = false,
}: WorkspaceApiStatusCardProps) {
  const [aiStatus, setAiStatus] = useState<LiveApiStatusPayload | null>(null);
  const [serverOk, setServerOk] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    async function loadApiTelemetry() {
      try {
        const [statusRes, healthRes] = await Promise.all([
          apiRequest<LiveApiStatusPayload>("/api/ai/status"),
          apiRequest<{ status?: string }>("/api/health").catch(() => ({
            status: "offline",
          })),
        ]);
        if (!alive) return;
        setAiStatus(statusRes);
        setServerOk(healthRes?.status === "ok");
      } catch {
        if (!alive) return;
        setServerOk(false);
      }
    }
    void loadApiTelemetry();
    const sync = () => void loadApiTelemetry();
    window.addEventListener("ripple-store-updated", sync);
    return () => {
      alive = false;
      window.removeEventListener("ripple-store-updated", sync);
    };
  }, []);

  const role: WorkspaceRole = profile?.role || "member";
  const caps = getRoleCapabilities(role);
  const myTeam = teams.find((t) => t.teamId === profile?.teamId);
  const resolvedModelId =
    aiStatus?.geminiModel || aiStatus?.model || "gemini-3.1-flash-lite";
  const resolvedModeId =
    aiStatus?.geminiApiMode || "structured_impact_graph";
  const modelMeta = GEMINI_MODEL_OPTIONS.find((m) => m.id === resolvedModelId);
  const modeMeta = GEMINI_API_MODE_OPTIONS.find((m) => m.id === resolvedModeId);

  if (compact) {
    return (
      <div
        data-testid="workspace-api-status-strip"
        className="liquid-glass liquid-sheen rounded-2xl px-3.5 py-2 flex flex-wrap items-center gap-3 text-xs"
      >
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              aiStatus?.configured
                ? "bg-emerald-500"
                : serverOk
                ? "bg-amber-500"
                : "bg-stone-400"
            }`}
          />
          <span className="font-mono font-semibold text-stone-900 dark:text-white">
            {modelMeta?.label || resolvedModelId}
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wide text-amber-700 dark:text-amber-400">
            {aiStatus?.billingTier === "paid" ? "Paid" : "Free Flash"}
          </span>
        </div>

        <span className="h-3.5 w-px bg-stone-900/15 dark:bg-white/15 hidden sm:inline-block" />

        <div className="flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
          <UserCheck className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span className="capitalize font-semibold">{role}</span>
          {myTeam && (
            <span className="text-stone-500 dark:text-stone-400 truncate max-w-[140px]">
              · {myTeam.name}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="workspace-api-status-card"
      className="liquid-card liquid-sheen rounded-2xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
            Workspace Scope &amp; Live API Engine
          </p>
          <h3 className="text-base font-bold text-stone-900 dark:text-white mt-0.5">
            {profile?.name || "Workspace Member"} ·{" "}
            <span className="capitalize text-amber-700 dark:text-amber-400">
              {role}
            </span>
          </h3>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            {profile?.email || "Verified session"} · Team:{" "}
            <span className="font-semibold text-stone-800 dark:text-stone-200">
              {myTeam?.name || profile?.teamId || "Product & Ops"}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {caps.canAccessStudio && (
            <Link
              to="/decisions/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-stone-950 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Studio</span>
            </Link>
          )}
          {caps.canAccessManagerOps && (
            <Link
              to="/operations"
              className="inline-flex items-center gap-1.5 rounded-xl app-subsurface px-3 py-1.5 text-xs font-semibold text-stone-800 dark:text-stone-100 hover:border-amber-500/45 border border-transparent transition-colors"
            >
              <Sliders className="h-3.5 w-3.5 text-amber-500" />
              <span>Operations</span>
            </Link>
          )}
          {caps.canAccessAdminConsole && (
            <Link
              to="/admin"
              className="inline-flex items-center gap-1.5 rounded-xl app-subsurface px-3 py-1.5 text-xs font-semibold text-stone-800 dark:text-stone-100 hover:border-amber-500/45 border border-transparent transition-colors"
            >
              <Shield className="h-3.5 w-3.5 text-amber-500" />
              <span>Admin Panel</span>
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl app-subsurface p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
            <Cpu className="h-3.5 w-3.5 text-amber-500" />
            <span>Active Gemini Model</span>
          </div>
          <p className="font-mono text-xs font-bold text-stone-900 dark:text-white truncate">
            {modelMeta?.label || resolvedModelId}
          </p>
          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
            {aiStatus?.billingTier === "paid"
              ? "Paid Reasoning Tier"
              : "Free Tier · Auto-Failover"}
          </p>
        </div>

        <div className="rounded-xl app-subsurface p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
            <Activity className="h-3.5 w-3.5 text-amber-500" />
            <span>API Mode &amp; Health</span>
          </div>
          <p className="text-xs font-bold text-stone-900 dark:text-white truncate">
            {modeMeta?.label || "Structured Impact Graph"}
          </p>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            {aiStatus?.configured
              ? "Live Gemini API Connected"
              : serverOk
              ? "Add key in Admin Panel > API Keys"
              : "Checking API Gateway..."}
          </p>
        </div>

        <div className="rounded-xl app-subsurface p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
            <Database className="h-3.5 w-3.5 text-amber-500" />
            <span>Cloud Data Sync</span>
          </div>
          <p className="font-mono text-xs font-bold text-stone-900 dark:text-white">
            {teams.length} Teams · {activeDecisionCount} Streams
          </p>
          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
            Live Firestore + 3D Arteries Active
          </p>
        </div>

        <div className="rounded-xl app-subsurface p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
            <Shield className="h-3.5 w-3.5 text-amber-500" />
            <span>Role Access Tier</span>
          </div>
          <p className="text-xs font-bold text-stone-900 dark:text-white capitalize">
            {role === "admin"
              ? "Admin · Full Governance"
              : role === "manager"
              ? "Manager · Studio & Ops"
              : "Member · Team Execution"}
          </p>
          <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
            {role === "admin"
              ? "Keys, Roles, Members, DB"
              : role === "manager"
              ? "Approve, Topology, Triage, Logs"
              : "3D Orb, Ripples & Own Tasks"}
          </p>
        </div>
      </div>
    </div>
  );
}
