import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  Database,
  Download,
  GitFork,
  KeyRound,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import AdminApiKeysPanel from "../components/AdminApiKeysPanel";
import { AdminGovernanceBarTrendChart } from "../components/EnergyAnalyticsHUD";
import DatabaseExplorer, {
  type DatabaseSnapshot,
} from "../components/DatabaseExplorer";
import { apiRequest } from "../lib/api";
import { firebaseProjectInfo } from "../lib/firebase";
import {
  buildAdminDecisionGraphSeries,
  formatFirestoreErrorForUi,
} from "../lib/workspaceRules";
import {
  KineticLiquidItem,
  useKineticSessionSeed,
} from "../components/KineticLiquidMotion";
import {
  emitLiveToast,
  formatDualTimestamp,
  type AccessRequestRecord,
  type AuditLogEntry,
  type TeamRecord,
  type UserRole,
  type WorkspaceUser,
} from "../data/seedData";
import { useAuth } from "../context/AuthContext";

type AdminTab = "requests" | "members" | "keys" | "database" | "topology";

const AUDIT_FILTERS = [
  { id: "all", label: "All" },
  { id: "approval", label: "Approvals" },
  { id: "reversal", label: "Reversals" },
  { id: "execution", label: "Tasks" },
  { id: "governance", label: "Admin & Keys" },
] as const;

export default function AdminConsole() {
  const { profile } = useAuth();
  const { seed: kineticSeed } = useKineticSessionSeed();

  const [activeTab, setActiveTab] = useState<AdminTab>("keys");
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [users, setUsers] = useState<WorkspaceUser[]>([]);
  const [requests, setRequests] = useState<AccessRequestRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [dbSnapshot, setDbSnapshot] = useState<DatabaseSnapshot | null>(null);
  const [loadingDb, setLoadingDb] = useState(false);

  const [auditFilter, setAuditFilter] = useState<string>("all");
  const [logSearch, setLogSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");

  // Add Member form state
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("member");
  const [newTeamId, setNewTeamId] = useState("team_product_ops");

  // Inline approval overrides per access request
  const [requestRoleDraft, setRequestRoleDraft] = useState<Record<string, UserRole>>({});
  const [requestTeamDraft, setRequestTeamDraft] = useState<Record<string, string>>({});

  // Inline delete confirm for members (no window.confirm)
  const [confirmRemoveUid, setConfirmRemoveUid] = useState("");

  const [banner, setBanner] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const loadConsole = useCallback(async () => {
    setLoadingDb(true);
    try {
      const [teamsRes, usersRes, reqRes, logsRes, dbRes] = await Promise.all([
        apiRequest<TeamRecord[]>("/teams", {}, profile),
        apiRequest<WorkspaceUser[]>("/admin/users", {}, profile),
        apiRequest<AccessRequestRecord[]>("/admin/requests", {}, profile),
        apiRequest<AuditLogEntry[]>("/admin/audit-logs", {}, profile),
        apiRequest<DatabaseSnapshot>("/admin/database", {}, profile),
      ]);
      const loadedTeams = teamsRes || [];
      setTeams(loadedTeams);
      setUsers(usersRes || []);
      setRequests(reqRes || []);
      setLogs(logsRes || []);
      setDbSnapshot(dbRes || null);
      if (loadedTeams.length > 0) {
        setNewTeamId((prev) =>
          loadedTeams.some((t) => t.teamId === prev)
            ? prev
            : loadedTeams[0].teamId
        );
      }
    } catch (err: any) {
      setError(
        formatFirestoreErrorForUi(err, "Failed to load admin control center.")
      );
    } finally {
      setLoadingDb(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadConsole();
    const sync = () => void loadConsole();
    window.addEventListener("ripple-store-updated", sync);
    return () => window.removeEventListener("ripple-store-updated", sync);
  }, [loadConsole]);

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map((t) => [t.teamId, t])),
    [teams]
  );

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === "pending"),
    [requests]
  );
  const reviewedRequests = useMemo(
    () => requests.filter((r) => r.status !== "pending"),
    [requests]
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (teamMap[u.teamId]?.name || u.teamId).toLowerCase().includes(q)
    );
  }, [users, memberSearch, teamMap]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (auditFilter !== "all" && l.category !== auditFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [logs, auditFilter, logSearch]);

  const adminDecisionSeries = useMemo(() => {
    const rawDecs = (dbSnapshot?.collections?.decisions || []) as Array<any>;
    const rawNodes = (dbSnapshot?.collections?.ripple_nodes || []) as Array<any>;
    return buildAdminDecisionGraphSeries(
      rawDecs.map((d) => ({
        decisionId: d.decisionId,
        title: d.title,
        blastRadiusScore: Number(d.blastRadiusScore || 0),
        status: String(d.status || "draft"),
        nodes: rawNodes.filter((n) => n.decisionId === d.decisionId),
      }))
    );
  }, [dbSnapshot]);

  const handleSeedReset = async () => {
    setBusyId("seed");
    setBanner("");
    setError("");
    try {
      const res = await apiRequest<{
        teamsCreated: number;
        decisionsCreated: number;
        nodesCreated: number;
      }>("/admin/seed", { method: "POST" }, profile);
      const msg = `Synchronized ${res.teamsCreated} teams, ${res.decisionsCreated} decisions, and ${res.nodesCreated} ripple tasks into Cloud Firestore.`;
      setBanner(msg);
      emitLiveToast({
        teamName: "Admin Console",
        teamColor: "#06B6D4",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadConsole();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to seed database.");
      setError(msg);
      emitLiveToast({
        teamName: "Admin Console",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleReviewRequest = async (
    reqItem: AccessRequestRecord,
    decision: "approved" | "rejected"
  ) => {
    setBusyId(reqItem.requestId);
    setBanner("");
    setError("");
    const role = requestRoleDraft[reqItem.requestId] || reqItem.requestedRole;
    const teamId = requestTeamDraft[reqItem.requestId] || reqItem.requestedTeamId;
    try {
      await apiRequest(
        `/admin/requests/${reqItem.requestId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: decision, role, teamId }),
        },
        profile
      );
      const msg =
        decision === "approved"
          ? `Approved ${reqItem.name} (${reqItem.email}) as ${role} on ${teamMap[teamId]?.name || teamId}.`
          : `Rejected access request for ${reqItem.name} (${reqItem.email}).`;
      setBanner(msg);
      emitLiveToast({
        teamName: "Access Governance",
        teamColor: decision === "approved" ? "#10B981" : "#F59E0B",
        message: msg,
        relativeTime: "just now",
        severity: decision === "approved" ? "emerald" : "amber",
      });
      await loadConsole();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(
        err,
        "Failed to review access request."
      );
      setError(msg);
      emitLiveToast({
        teamName: "Access Governance",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner("");
    setError("");
    if (!newEmail.trim() || !newEmail.includes("@")) {
      const msg = "Please enter a valid email address for the new member.";
      setError(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
      return;
    }
    setBusyId("add_member");
    try {
      const added = await apiRequest<WorkspaceUser>(
        "/admin/users",
        {
          method: "POST",
          body: JSON.stringify({
            name: newName.trim() || newEmail.split("@")[0],
            email: newEmail.trim().toLowerCase(),
            title: newTitle.trim() || "Team Specialist",
            role: newRole,
            teamId: newTeamId,
          }),
        },
        profile
      );
      setNewName("");
      setNewEmail("");
      setNewTitle("");
      setNewRole("member");
      const msg = `Added ${added.name} (${added.email}) as ${added.role} in ${teamMap[added.teamId]?.name || added.teamId}.`;
      setBanner(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadConsole();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to add member.");
      setError(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleUserUpdate = async (
    uid: string,
    patch: { role?: UserRole; teamId?: string; status?: "active" | "pending" | "disabled" }
  ) => {
    setBusyId(uid);
    setBanner("");
    setError("");
    try {
      await apiRequest(
        `/admin/users/${uid}`,
        {
          method: "PATCH",
          body: JSON.stringify(patch),
        },
        profile
      );
      const msg = "Updated member permissions and logged audit event.";
      setBanner(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#06B6D4",
        message: msg,
        relativeTime: "just now",
        severity: "cyan",
      });
      await loadConsole();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to update member.");
      setError(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleRemoveMember = async (u: WorkspaceUser) => {
    setBusyId(u.uid);
    setBanner("");
    setError("");
    try {
      await apiRequest(`/admin/users/${u.uid}`, { method: "DELETE" }, profile);
      setConfirmRemoveUid("");
      const msg = `Removed ${u.name} (${u.email}) from workspace.`;
      setBanner(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#F59E0B",
        message: msg,
        relativeTime: "just now",
        severity: "amber",
      });
      await loadConsole();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(err, "Failed to remove member.");
      setError(msg);
      emitLiveToast({
        teamName: "Member Directory",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyId("");
    }
  };

  const handleToggleDep = async (team: TeamRecord, targetId: string) => {
    const next = new Set(team.dependencies || []);
    if (next.has(targetId)) next.delete(targetId);
    else next.add(targetId);
    setBusyId(team.teamId);
    setBanner("");
    setError("");
    try {
      await apiRequest(
        `/teams/${team.teamId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ dependencies: Array.from(next) }),
        },
        profile
      );
      const msg = `Updated ${team.name} dependencies (${next.size} linked teams).`;
      setBanner(msg);
      emitLiveToast({
        teamName: team.name,
        teamColor: team.color,
        message: msg,
        relativeTime: "just now",
        severity: "cyan",
      });
      await loadConsole();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(
        err,
        "Failed to update team topology."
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

  const handleExportLogs = () => {
    const blob = new Blob([JSON.stringify(filteredLogs, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ripple-audit-logs-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    emitLiveToast({
      teamName: "Audit Logs",
      teamColor: "#06B6D4",
      message: `Exported ${filteredLogs.length} audit log records as JSON.`,
      relativeTime: "just now",
      severity: "cyan",
    });
  };

  const decisionCount = dbSnapshot?.collections?.decisions?.length || 0;
  const nodeCount = dbSnapshot?.collections?.ripple_nodes?.length || 0;
  const keyCount = dbSnapshot?.collections?.admin_integrations?.length || 0;

  return (
    <div className="min-h-full p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-bold text-stone-900 dark:text-white tracking-tight">
            Admin Console
          </h1>
          <span className="font-mono text-xs text-stone-500 dark:text-stone-400">
            Firestore Live · {firebaseProjectInfo.projectId}
          </span>
        </div>

        <button
          type="button"
          disabled={busyId === "seed"}
          onClick={handleSeedReset}
          className="liquid-card liquid-card-interactive rounded-xl px-4 py-2 text-xs font-semibold text-stone-800 dark:text-amber-300 inline-flex items-center gap-2 whitespace-nowrap"
        >
          <Database className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
          <span>{busyId === "seed" ? "Syncing..." : "Seed Firestore"}</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            label: "API Keys",
            value: keyCount,
            accent: "text-amber-600 dark:text-amber-400",
            tab: "keys" as AdminTab,
          },
          {
            label: "Pending",
            value: pendingRequests.length,
            accent:
              pendingRequests.length > 0
                ? "text-amber-600 dark:text-amber-400"
                : "text-stone-900 dark:text-white",
            tab: "requests" as AdminTab,
          },
          {
            label: "Members",
            value: users.length,
            accent: "text-emerald-600 dark:text-emerald-400",
            tab: "members" as AdminTab,
          },
          {
            label: "Decisions",
            value: decisionCount,
            accent: "text-stone-900 dark:text-white",
            tab: "database" as AdminTab,
          },
          {
            label: "Ripples",
            value: nodeCount,
            accent: "text-stone-900 dark:text-white",
            tab: "database" as AdminTab,
          },
          {
            label: "Logs",
            value: logs.length,
            accent: "text-stone-900 dark:text-white",
            tab: "topology" as AdminTab,
          },
        ].map((card, idx) => (
          <KineticLiquidItem
            key={card.label}
            index={idx}
            sessionSeed={kineticSeed}
            scatterIntensity={0.95}
            scrollStrength={0.7}
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab(card.tab);
                setBanner("");
                setError("");
              }}
              className="w-full liquid-card liquid-card-interactive liquid-sheen rounded-2xl p-4 text-left"
            >
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                {card.label}
              </p>
              <p
                className={`font-mono text-2xl font-bold tabular-nums mt-1 ${card.accent}`}
              >
                {card.value}
              </p>
            </button>
          </KineticLiquidItem>
        ))}
      </div>

      {/* Distinct Admin Multi-Stream Governance Chart */}
      {adminDecisionSeries.length > 0 && (
        <KineticLiquidItem
          index={7}
          sessionSeed={kineticSeed}
          scatterIntensity={0.85}
          scrollStrength={0.65}
        >
          <div className="liquid-card liquid-sheen rounded-2xl p-5">
            <AdminGovernanceBarTrendChart data={adminDecisionSeries} />
          </div>
        </KineticLiquidItem>
      )}

      {banner && (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-3.5 text-sm text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5 overflow-hidden">
          <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words leading-relaxed">{banner}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-3.5 text-sm text-rose-800 dark:text-rose-200 flex items-start gap-2.5 overflow-hidden"
        >
          <AlertCircle className="h-5 w-5 text-rose-500 shrink-0 mt-0.5" />
          <span className="min-w-0 break-words leading-relaxed">{error}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-stone-900/10 dark:border-white/10 pb-3">
        {(
          [
            {
              id: "keys",
              label: "Gemini API & Keys",
              icon: KeyRound,
            },
            {
              id: "requests",
              label: "Role Requests",
              icon: UserCheck,
              badge: pendingRequests.length,
            },
            {
              id: "members",
              label: "Members & Roles",
              icon: Users,
              badge: users.length,
            },
            {
              id: "database",
              label: "Database Explorer",
              icon: Database,
            },
            {
              id: "topology",
              label: "Topology & Logs",
              icon: GitFork,
            },
          ] as {
            id: AdminTab;
            label: string;
            icon: typeof Users;
            badge?: number;
          }[]
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setBanner("");
                setError("");
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
                active
                  ? "bg-amber-500 text-stone-950 shadow-sm"
                  : "liquid-card text-stone-700 dark:text-stone-200 hover:border-amber-500/40"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {typeof tab.badge === "number" && tab.badge > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-mono ${
                    active
                      ? "bg-black/15 text-white dark:text-slate-950"
                      : tab.id === "requests"
                      ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                      : "bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ACCESS REQUESTS */}
      {activeTab === "requests" && (
        <KineticLiquidItem
          index={10}
          sessionSeed={kineticSeed}
          scatterIntensity={0.85}
          scrollStrength={0.5}
          className="space-y-6"
        >
          <section className="liquid-glass liquid-sheen rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Pending Access Requests ({pendingRequests.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Assign a role and team, then approve to immediately activate their workspace account.
                </p>
              </div>
            </div>

            {pendingRequests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-white/15 py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                No pending access requests right now. New users who sign in with Google for the first time will appear here.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingRequests.map((reqItem) => {
                  const selectedRole =
                    requestRoleDraft[reqItem.requestId] || reqItem.requestedRole;
                  const selectedTeam =
                    requestTeamDraft[reqItem.requestId] || reqItem.requestedTeamId;
                  const dual = formatDualTimestamp(reqItem.createdAt);
                  const isBusy = busyId === reqItem.requestId;

                  return (
                    <div
                      key={reqItem.requestId}
                      className="rounded-2xl app-subsurface p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-slate-900 dark:text-white">
                            {reqItem.name}
                          </span>
                          <span className="font-mono text-xs text-cyan-700 dark:text-cyan-300">
                            {reqItem.email}
                          </span>
                          <span className="rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300">
                            Pending
                          </span>
                        </div>
                        <p className="text-sm text-slate-600 dark:text-slate-300">
                          {reqItem.note || "Requested workspace membership."}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          Submitted {dual.utc} · {dual.ist}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <select
                          value={selectedRole}
                          disabled={isBusy}
                          onChange={(e) =>
                            setRequestRoleDraft((prev) => ({
                              ...prev,
                              [reqItem.requestId]: e.target.value as UserRole,
                            }))
                          }
                          aria-label={`Assign role for ${reqItem.name}`}
                          className="rounded-xl app-input px-3 py-2 text-xs font-bold"
                        >
                          <option value="member">Member</option>
                          <option value="manager">Manager</option>
                          <option value="admin">Admin</option>
                        </select>

                        <select
                          value={selectedTeam}
                          disabled={isBusy}
                          onChange={(e) =>
                            setRequestTeamDraft((prev) => ({
                              ...prev,
                              [reqItem.requestId]: e.target.value,
                            }))
                          }
                          aria-label={`Assign team for ${reqItem.name}`}
                          className="rounded-xl app-input px-3 py-2 text-xs font-medium max-w-[175px]"
                        >
                          {teams.map((t) => (
                            <option key={t.teamId} value={t.teamId}>
                              {t.name}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewRequest(reqItem, "approved")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-bold text-white dark:text-slate-950 active:scale-95 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Accept</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReviewRequest(reqItem, "rejected")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 active:scale-95 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {reviewedRequests.length > 0 && (
            <section className="liquid-glass rounded-2xl p-6 space-y-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Reviewed Requests ({reviewedRequests.length})
              </h3>
              <div className="space-y-2">
                {reviewedRequests.map((item) => (
                  <div
                    key={item.requestId}
                    className="rounded-xl app-subsurface px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {item.name}
                      </span>{" "}
                      <span className="font-mono text-slate-500">({item.email})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-bold uppercase ${
                          item.status === "approved"
                            ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                            : "bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300"
                        }`}
                      >
                        {item.status}
                      </span>
                      {item.reviewedBy && (
                        <span className="text-slate-500 dark:text-slate-400">
                          by {item.reviewedBy}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </KineticLiquidItem>
      )}

      {/* TAB 2: MEMBERS & ROLES */}
      {activeTab === "members" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Add Member Form */}
          <KineticLiquidItem
            index={12}
            sessionSeed={kineticSeed}
            scatterIntensity={0.9}
            scrollStrength={0.55}
            className="xl:col-span-4"
          >
            <section className="liquid-glass liquid-sheen rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <UserPlus className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                <h2 className="text-lg font-bold text-stone-900 dark:text-white">
                Add Workspace Member
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pre-authorize a member by email so they enter the workspace immediately on Google Sign-In.
            </p>

            <form onSubmit={handleAddMember} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Jordan Patel"
                  className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="jordan@company.com"
                  className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Job Title
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Security Architect"
                  className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Role
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="w-full rounded-xl app-input px-3 py-2.5 text-sm font-semibold"
                  >
                    <option value="member">Member</option>
                    <option value="manager">Manager</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Team
                  </label>
                  <select
                    value={newTeamId}
                    onChange={(e) => setNewTeamId(e.target.value)}
                    className="w-full rounded-xl app-input px-3 py-2.5 text-sm font-medium"
                  >
                    {teams.map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={busyId === "add_member"}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-sm font-bold text-stone-950 active:scale-[0.99] disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {busyId === "add_member" ? "Adding Member..." : "Add Member"}
                </span>
              </button>
            </form>
            </section>
          </KineticLiquidItem>

          {/* Members Directory */}
          <KineticLiquidItem
            index={13}
            sessionSeed={kineticSeed}
            scatterIntensity={0.9}
            scrollStrength={0.55}
            className="xl:col-span-8"
          >
            <section className="liquid-glass liquid-sheen rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-emerald-500" />
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Member Directory ({filteredMembers.length})
                </h2>
              </div>

              <div className="relative min-w-[220px]">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search name, email, role..."
                  className="w-full rounded-xl app-input pl-9 pr-3 py-2 text-xs focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
              {filteredMembers.map((u) => {
                const isSelf = u.uid === profile?.uid;
                const isBusy = busyId === u.uid;
                const isConfirming = confirmRemoveUid === u.uid;
                return (
                  <div
                    key={u.uid}
                    className="rounded-xl app-subsurface p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-xs font-extrabold text-cyan-700 dark:text-cyan-300 shrink-0">
                        {u.initials || "WU"}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {u.name}
                          </p>
                          {isSelf && (
                            <span className="rounded-md bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-700 dark:text-cyan-300">
                              YOU
                            </span>
                          )}
                          {u.status && u.status !== "active" && (
                            <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                              {u.status}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {u.email} · {u.title}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={u.role}
                        disabled={isBusy || isSelf}
                        onChange={(e) =>
                          handleUserUpdate(u.uid, {
                            role: e.target.value as UserRole,
                          })
                        }
                        aria-label={`Role for ${u.name}`}
                        className="rounded-xl app-input px-2.5 py-1.5 text-xs font-bold disabled:opacity-60"
                      >
                        <option value="admin">Admin</option>
                        <option value="manager">Manager</option>
                        <option value="member">Member</option>
                      </select>

                      <select
                        value={u.teamId}
                        disabled={isBusy}
                        onChange={(e) =>
                          handleUserUpdate(u.uid, { teamId: e.target.value })
                        }
                        aria-label={`Team for ${u.name}`}
                        className="rounded-xl app-input px-2.5 py-1.5 text-xs font-medium max-w-[155px]"
                      >
                        {teams.map((t) => (
                          <option key={t.teamId} value={t.teamId}>
                            {t.name}
                          </option>
                        ))}
                      </select>

                      {!isSelf && (
                        <>
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRemoveMember(u)}
                                className="rounded-xl bg-rose-500 hover:bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveUid("")}
                                className="rounded-xl app-input px-2 py-1.5 text-xs font-semibold"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmRemoveUid(u.uid)}
                              aria-label={`Remove ${u.name}`}
                              className="rounded-xl p-2 text-slate-500 hover:bg-rose-500/15 hover:text-rose-500"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            </section>
          </KineticLiquidItem>
        </div>
      )}

      {/* TAB 3: API KEYS & AI ENGINE */}
      {activeTab === "keys" && (
        <KineticLiquidItem
          index={14}
          sessionSeed={kineticSeed}
          scatterIntensity={0.85}
          scrollStrength={0.5}
        >
          <AdminApiKeysPanel />
        </KineticLiquidItem>
      )}

      {/* TAB 4: DATABASE EXPLORER */}
      {activeTab === "database" && (
        <KineticLiquidItem
          index={15}
          sessionSeed={kineticSeed}
          scatterIntensity={0.85}
          scrollStrength={0.5}
        >
          <DatabaseExplorer
            snapshot={dbSnapshot}
            loading={loadingDb}
            onRefresh={() => void loadConsole()}
          />
        </KineticLiquidItem>
      )}

      {/* TAB 5: TOPOLOGY & AUDIT LOGS */}
      {activeTab === "topology" && (
        <div className="space-y-6">
          <KineticLiquidItem
            index={16}
            sessionSeed={kineticSeed}
            scatterIntensity={0.85}
            scrollStrength={0.5}
          >
            <section className="liquid-glass liquid-sheen rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <GitFork className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Team Connections ({teams.length} Teams)
                </h2>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Click a team button to link or unlink direct dependencies
              </span>
            </div>

            <div className="space-y-3">
              {teams.map((team) => (
                <div
                  key={team.teamId}
                  className="rounded-xl app-subsurface p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="min-w-[200px]">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: team.color }}
                      />
                      <span className="text-[15px] font-bold text-slate-900 dark:text-white">
                        {team.name}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Lead: {team.lead} · {team.headcount} members
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {teams
                      .filter((c) => c.teamId !== team.teamId)
                      .map((candidate) => {
                        const linked = (team.dependencies || []).includes(
                          candidate.teamId
                        );
                        return (
                          <button
                            key={candidate.teamId}
                            type="button"
                            disabled={busyId === team.teamId}
                            onClick={() => handleToggleDep(team, candidate.teamId)}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-all ${
                              linked
                                ? "bg-cyan-500/15 border-cyan-500/45 text-cyan-800 dark:text-cyan-200"
                                : "bg-white dark:bg-[#0B0F17] border-slate-200 dark:border-white/10 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                            }`}
                          >
                            {linked ? "→ " : "+ "}
                            {candidate.name}
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </div>
            </section>
          </KineticLiquidItem>

          <KineticLiquidItem
            index={17}
            sessionSeed={kineticSeed}
            scatterIntensity={0.85}
            scrollStrength={0.5}
          >
            <section className="liquid-glass liquid-sheen rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Clock className="h-5 w-5 text-indigo-500" />
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Audit &amp; Activity Logs ({filteredLogs.length})
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Filter logs..."
                    className="w-full rounded-xl app-input pl-8 pr-3 py-1.5 text-xs focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div className="inline-flex flex-wrap rounded-xl app-subsurface p-1 gap-1">
                  {AUDIT_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuditFilter(f.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                        auditFilter === f.id
                          ? "bg-cyan-500 text-white dark:text-slate-950"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExportLogs}
                  className="rounded-xl app-subsurface px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-cyan-500/40 inline-flex items-center gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead className="border-b border-slate-200 dark:border-white/10 text-xs font-bold uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 pr-3">Event</th>
                    <th className="py-3 pr-3">Details &amp; Actor</th>
                    <th className="py-3">Time (UTC / IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06] align-top">
                  {filteredLogs.map((log) => {
                    const dual = formatDualTimestamp(log.timestamp);
                    return (
                      <tr key={log.logId}>
                        <td className="py-3.5 pr-3 whitespace-nowrap">
                          <span
                            className={`rounded-md border px-2.5 py-1 text-xs font-bold uppercase ${
                              log.category === "reversal"
                                ? "bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300"
                                : log.category === "approval"
                                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                                : "bg-cyan-500/15 border-cyan-500/30 text-cyan-800 dark:text-cyan-300"
                            }`}
                          >
                            {log.action.replace(/_/g, " ")}
                          </span>
                        </td>
                        <td className="py-3.5 pr-3">
                          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                            {log.summary}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                            {log.actorEmail} ({log.actorRole}) · target: {log.targetId}
                          </p>
                        </td>
                        <td className="py-3.5 whitespace-nowrap font-mono text-xs">
                          <p className="text-slate-700 dark:text-slate-300">{dual.utc}</p>
                          <p className="text-cyan-700 dark:text-cyan-400 mt-0.5">
                            {dual.ist}
                          </p>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </section>
          </KineticLiquidItem>
        </div>
      )}
    </div>
  );
}
