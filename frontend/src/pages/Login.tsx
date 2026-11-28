import { useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  Briefcase,
  Check,
  Clock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
  Waves,
} from "lucide-react";
import {
  buildSeedStore,
  DEMO_ACCOUNTS,
  type DemoRole,
  type UserRole,
} from "../data/seedData";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { BOOTSTRAPPED_ADMIN_EMAIL } from "../lib/firebase";
import { formatFirestoreErrorForUi } from "../lib/workspaceRules";
import {
  KineticLiquidItem,
  useKineticSessionSeed,
} from "../components/KineticLiquidMotion";

const DEFAULT_TEAMS = buildSeedStore().teams;

const ROLE_OPTIONS: {
  id: UserRole;
  title: string;
  accessNote: string;
  instant: boolean;
}[] = [
  {
    id: "member",
    title: "Member",
    accessNote: "Pre-assigned · Instant entry",
    instant: true,
  },
  {
    id: "manager",
    title: "Manager",
    accessNote: "Needs Admin approval",
    instant: false,
  },
  {
    id: "admin",
    title: "Admin",
    accessNote: "Needs Admin approval",
    instant: false,
  },
];

export default function Login() {
  const {
    user,
    firebaseUser,
    profile,
    pendingRequest,
    needsAccessRequest,
    loading,
    isFirebaseConfigured,
    signInWithGoogle,
    signInAsDemo,
    refreshAuthStatus,
    logout,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { seed: kineticSeed } = useKineticSessionSeed();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get("next") || "/command";
  const safeNext =
    nextPath.startsWith("/") && !nextPath.startsWith("//")
      ? nextPath
      : "/command";

  const [selectedRole, setSelectedRole] = useState<UserRole>("member");
  const [selectedTeamId, setSelectedTeamId] = useState(
    DEFAULT_TEAMS[0]?.teamId || "team_core_platform"
  );
  const [requestNote, setRequestNote] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  if (!loading && user) {
    return <Navigate to={safeNext} replace />;
  }

  const handleGoogleAuth = async () => {
    setError("");
    setSubmitting(true);
    try {
      await signInWithGoogle({
        requestedRole: selectedRole,
        requestedTeamId: selectedTeamId,
        note: requestNote.trim() || undefined,
      });
    } catch (err: any) {
      const msg = err?.message || "Google sign-in failed.";
      if (msg.includes("popup-closed-by-user")) {
        setError("Sign-in window was closed before completing Google authentication.");
      } else {
        setError(formatFirestoreErrorForUi(err, "Google sign-in failed."));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckApproval = async () => {
    setRefreshing(true);
    setError("");
    try {
      await refreshAuthStatus();
    } catch (err: any) {
      setError(err?.message || "Unable to refresh account status.");
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen w-screen overflow-y-auto flex items-center justify-center obsidian-canvas-bg p-4 sm:p-6 relative">
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-5 right-5 z-20 liquid-card rounded-xl px-3.5 py-2 text-xs font-semibold text-stone-700 dark:text-stone-200 inline-flex items-center gap-2"
      >
        {isDark ? (
          <>
            <Sun className="h-4 w-4 text-amber-400" />
            <span>Light</span>
          </>
        ) : (
          <>
            <Moon className="h-4 w-4 text-amber-600" />
            <span>Dark</span>
          </>
        )}
      </button>

      <KineticLiquidItem
        index={0}
        sessionSeed={kineticSeed}
        scatterIntensity={0.85}
        scrollDisperse={false}
        className="w-full max-w-[468px] my-8"
      >
        <div className="w-full liquid-glass liquid-sheen rounded-3xl p-7 sm:p-8 space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-stone-900/[0.08] dark:border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
              <Waves className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-stone-900 dark:text-white tracking-tight">
                The Ripple Effect
              </h1>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Decision Impact &amp; Telemetry Workspace
              </p>
            </div>
          </div>

          <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400">
            GOOGLE SSO
          </span>
        </div>

        {/* Disabled / Account Review State */}
        {firebaseUser && needsAccessRequest ? (
          <div className="space-y-4">
            <div className="rounded-2xl app-subsurface p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-stone-900 dark:text-white truncate">
                  {firebaseUser.displayName || "Google Account"}
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  {firebaseUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-lg app-input px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:text-rose-500"
              >
                Sign Out
              </button>
            </div>

            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
                <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                <p className="text-sm font-semibold">
                  {profile?.status === "disabled"
                    ? "Account Disabled"
                    : "Account Pending Activation"}
                </p>
              </div>
              <p className="text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
                {pendingRequest
                  ? `Your ${pendingRequest.requestedRole} request is queued for administrator review.`
                  : "Contact your workspace administrator to re-enable access for this account."}
              </p>
            </div>

            <button
              type="button"
              disabled={refreshing}
              onClick={handleCheckApproval}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-3 text-sm font-bold text-stone-950 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
              <span>{refreshing ? "Checking Status..." : "Refresh Status"}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Step 1: Role Selection */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Select Workspace Role
                </label>
                <span className="text-[11px] text-stone-500 dark:text-stone-400">
                  Member is pre-assigned
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {ROLE_OPTIONS.map((opt, idx) => {
                  const active = selectedRole === opt.id;
                  return (
                    <KineticLiquidItem
                      key={opt.id}
                      index={2 + idx}
                      sessionSeed={kineticSeed}
                      scatterIntensity={0.75}
                      scrollDisperse={false}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedRole(opt.id)}
                        className={`w-full h-full rounded-xl p-3 text-left border transition-all ${
                          active
                            ? "bg-amber-500/15 border-amber-500/60 text-stone-900 dark:text-white"
                            : "app-subsurface border-transparent hover:border-stone-400/30 dark:hover:border-white/15 text-stone-700 dark:text-stone-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold">{opt.title}</span>
                          {active && (
                            <Check className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                          )}
                        </div>
                        <p className="text-[10px] leading-snug text-stone-500 dark:text-stone-400 mt-1">
                          {opt.accessNote}
                        </p>
                      </button>
                    </KineticLiquidItem>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Team Selection */}
            <div className="space-y-1.5">
              <label
                htmlFor="login-team-select"
                className="block text-xs font-semibold text-stone-700 dark:text-stone-300"
              >
                Team Assignment
              </label>
              <select
                id="login-team-select"
                value={selectedTeamId}
                onChange={(e) => setSelectedTeamId(e.target.value)}
                className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm font-medium focus:border-amber-500 focus:outline-none"
              >
                {DEFAULT_TEAMS.map((t) => (
                  <option key={t.teamId} value={t.teamId}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Optional Note when requesting Manager or Admin */}
            {selectedRole !== "member" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-role-note"
                  className="block text-xs font-semibold text-stone-700 dark:text-stone-300"
                >
                  Permission Note for Admin (optional)
                </label>
                <input
                  id="login-role-note"
                  type="text"
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  placeholder={`Why you need ${selectedRole} permissions...`}
                  className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
                <p className="text-[11px] text-amber-700 dark:text-amber-300/90 leading-relaxed">
                  You will sign in immediately as an active Member while your{" "}
                  <span className="font-semibold capitalize">{selectedRole}</span>{" "}
                  upgrade request awaits Admin approval in{" "}
                  <span className="font-mono">/admin</span>.
                </p>
              </div>
            )}

            {/* Primary Google Sign-In CTA */}
            <button
              type="button"
              disabled={submitting || !isFirebaseConfigured}
              onClick={handleGoogleAuth}
              className="w-full inline-flex items-center justify-center gap-3 rounded-xl bg-amber-500 hover:bg-amber-400 px-5 py-3.5 text-sm font-bold text-stone-950 shadow-lg shadow-amber-500/20 disabled:opacity-50 transition-all active:scale-[0.99]"
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.18v2.98h5.38c-.23 1.37-1.56 4.02-5.38 4.02-3.24 0-5.88-2.68-5.88-6s2.64-6 5.88-6c1.85 0 3.09.79 3.8 1.47l2.59-2.5C16.9 3.52 14.74 2.5 12.17 2.5 6.91 2.5 2.67 6.74 2.67 12s4.24 9.5 9.5 9.5c5.48 0 9.12-3.85 9.12-9.28 0-.62-.07-1.09-.14-1.12Z"
                />
              </svg>
              <span>
                {submitting
                  ? "Signing in with Google..."
                  : "Continue with Google / Gmail"}
              </span>
            </button>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2 overflow-hidden"
              >
                <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words leading-relaxed">{error}</span>
              </div>
            )}

            {/* Instant Demo Accounts */}
            <div className="pt-3 border-t border-stone-900/[0.08] dark:border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-700 dark:text-stone-300">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  <span>Instant Demo Accounts</span>
                </span>
                <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                  1-Click Role Preview
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      role: "member" as DemoRole,
                      label: "Demo Member",
                      scope: "Scoped Inbox",
                      accent:
                        "text-cyan-700 dark:text-cyan-300 border-cyan-500/30 hover:border-cyan-500/60",
                    },
                    {
                      role: "manager" as DemoRole,
                      label: "Demo Manager",
                      scope: "Studio & Ops",
                      accent:
                        "text-amber-700 dark:text-amber-300 border-amber-500/35 hover:border-amber-500/70",
                    },
                  ] as const
                ).map((item) => {
                  const persona = DEMO_ACCOUNTS[item.role];
                  return (
                    <button
                      key={item.role}
                      type="button"
                      data-testid={`demo-login-${item.role}`}
                      disabled={submitting}
                      onClick={() => void signInAsDemo(item.role)}
                      className={`rounded-xl app-subsurface border p-2.5 text-left transition-all active:scale-95 disabled:opacity-50 ${item.accent}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold leading-tight">
                          {item.label}
                        </span>
                        <Briefcase className="h-3 w-3 shrink-0 opacity-75" />
                      </div>
                      <p className="text-[10px] font-semibold text-stone-800 dark:text-stone-200 truncate mt-1">
                        {persona.name}
                      </p>
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
                        {item.scope}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clean Policy Footer */}
            <div className="pt-3 border-t border-stone-900/[0.08] dark:border-white/[0.08] space-y-2 text-xs text-stone-500 dark:text-stone-400">
              <div className="flex items-start gap-2">
                <UserCheck className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  Any Gmail or Google account can sign in immediately with the pre-assigned{" "}
                  <strong className="text-stone-800 dark:text-stone-200">Member</strong> role.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Workspace Owner (
                  <span className="font-mono text-stone-700 dark:text-stone-300">
                    {BOOTSTRAPPED_ADMIN_EMAIL}
                  </span>
                  ) receives automatic Admin governance access.
                </span>
              </div>
            </div>
          </div>
        )}
        </div>
      </KineticLiquidItem>
    </div>
  );
}
