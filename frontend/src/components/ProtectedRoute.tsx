import { useState, type ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  Lock,
  Orbit,
  RefreshCw,
  Send,
} from "lucide-react";
import type { UserRole } from "../data/seedData";
import { useAuth } from "../context/AuthContext";

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: UserRole[];
}

export default function ProtectedRoute({
  children,
  allowedRoles,
}: ProtectedRouteProps) {
  const {
    user,
    profile,
    pendingRequest,
    loading,
    submitAccessRequest,
    refreshAuthStatus,
  } = useAuth();
  const location = useLocation();
  const [requesting, setRequesting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [errMsg, setErrMsg] = useState("");

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center obsidian-canvas-bg text-sm font-medium text-stone-500 dark:text-stone-400">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  const currentRole: UserRole = profile?.role || "member";
  if (allowedRoles && !allowedRoles.includes(currentRole)) {
    const targetRole: UserRole = allowedRoles.includes("manager")
      ? "manager"
      : "admin";

    const handleRequestUpgrade = async () => {
      setRequesting(true);
      setErrMsg("");
      setFeedback("");
      try {
        await submitAccessRequest({
          requestedRole: targetRole,
          requestedTeamId: profile?.teamId || "team_product_ops",
          note: `Requesting ${targetRole} permission to access ${location.pathname}.`,
        });
        setFeedback(
          `Your ${targetRole} permission request has been sent to the workspace admin.`
        );
      } catch (err: any) {
        setErrMsg(err?.message || "Could not submit permission request.");
      } finally {
        setRequesting(false);
      }
    };

    const handleRefresh = async () => {
      setRefreshing(true);
      try {
        await refreshAuthStatus();
      } finally {
        setRefreshing(false);
      }
    };

    return (
      <div className="h-full w-full flex items-center justify-center p-6 obsidian-canvas-bg">
        <div className="max-w-md w-full liquid-glass rounded-3xl p-8 text-center space-y-5">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
            <Lock className="h-7 w-7 text-amber-500" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-bold text-stone-900 dark:text-white">
              {targetRole === "admin"
                ? "Admin Permission Required"
                : "Manager Permission Required"}
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
              Signed in as{" "}
              <span className="font-semibold text-stone-900 dark:text-white">
                {profile?.email}
              </span>{" "}
              (
              <span className="font-mono font-semibold uppercase text-amber-600 dark:text-amber-400">
                {currentRole}
              </span>
              ). Accessing this section requires{" "}
              <span className="font-mono font-semibold uppercase">
                {allowedRoles.join(" / ")}
              </span>{" "}
              approval from an administrator.
            </p>
          </div>

          {pendingRequest && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2">
              <Clock className="h-4 w-4 text-amber-500 shrink-0" />
              <span>
                Pending upgrade request for{" "}
                <strong className="uppercase">{pendingRequest.requestedRole}</strong>
              </span>
            </div>
          )}

          {feedback && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {errMsg && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs text-rose-800 dark:text-rose-200">
              {errMsg}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <Link
              to="/command"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl app-subsurface px-4 py-2.5 text-xs font-bold text-stone-800 dark:text-stone-100"
            >
              <Orbit className="h-4 w-4 text-amber-500" />
              <span>Back to Command</span>
            </Link>

            {pendingRequest ? (
              <button
                type="button"
                disabled={refreshing}
                onClick={handleRefresh}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-stone-950 transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                />
                <span>Check Approval</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={requesting}
                onClick={handleRequestUpgrade}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-stone-950 disabled:opacity-50 transition-colors"
              >
                <Send className="h-4 w-4" />
                <span>
                  {requesting
                    ? "Sending..."
                    : `Request ${targetRole.charAt(0).toUpperCase() + targetRole.slice(1)} Access`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
