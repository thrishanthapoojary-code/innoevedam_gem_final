import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  Inbox,
  KeyRound,
  LogOut,
  Moon,
  Orbit,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Waves,
  X,
} from "lucide-react";
import {
  buildSeedStore,
  emitLiveToast,
  formatDualTimestamp,
  type NotificationRecord,
  type TickerActivity,
  type UserRole,
} from "../data/seedData";
import {
  markAllNotificationsRead,
  markNotificationRead,
  subscribeToNotifications,
} from "../lib/firestoreStore";
import { isNotificationUnreadForUser } from "../lib/workspaceRules";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";

const DEFAULT_TEAMS = buildSeedStore().teams;

interface NavItem {
  to: string;
  label: string;
  icon: typeof Orbit;
  allowedRoles?: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: "/command", label: "Command", icon: Orbit },
  {
    to: "/decisions/new",
    label: "Studio",
    icon: Sparkles,
    allowedRoles: ["admin", "manager"],
  },
  {
    to: "/operations",
    label: "Operations",
    icon: SlidersHorizontal,
    allowedRoles: ["admin", "manager"],
  },
  { to: "/my-ripples", label: "Ripple Inbox", icon: Inbox },
  {
    to: "/admin",
    label: "Admin",
    icon: Shield,
    allowedRoles: ["admin"],
  },
];

const SIDEBAR_STORAGE_KEY = "ripple_sidebar_collapsed";

export default function Layout() {
  const {
    profile,
    user,
    isLiveFirebaseSession,
    isDemoSession,
    pendingRequest,
    submitAccessRequest,
    refreshAuthStatus,
    signInAsDemo,
    logout,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const activeRole: UserRole = profile?.role || "member";

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [liveNotifToast, setLiveNotifToast] =
    useState<NotificationRecord | null>(null);
  const [actionToast, setActionToast] = useState<TickerActivity | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const initialNotifSyncRef = useRef<boolean>(true);

  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [reqRole, setReqRole] = useState<UserRole>(
    activeRole === "manager" ? "admin" : "manager"
  );
  const [reqTeamId, setReqTeamId] = useState(
    profile?.teamId || DEFAULT_TEAMS[0]?.teamId || "team_core_platform"
  );
  const [reqNote, setReqNote] = useState("");
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqFeedback, setReqFeedback] = useState("");
  const [reqError, setReqError] = useState("");
  const [refreshingRole, setRefreshingRole] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore storage quota errors
    }
  }, [collapsed]);

  useEffect(() => {
    seenNotifIdsRef.current.clear();
    initialNotifSyncRef.current = true;

    if (!isLiveFirebaseSession || !profile?.uid) {
      setNotifications([]);
      return undefined;
    }

    const unsub = subscribeToNotifications(profile, (items) => {
      setNotifications(items);

      if (initialNotifSyncRef.current) {
        items.forEach((n) => seenNotifIdsRef.current.add(n.notifId));
        initialNotifSyncRef.current = false;
        return;
      }

      const newestUnread = items.find(
        (n) =>
          !seenNotifIdsRef.current.has(n.notifId) &&
          isNotificationUnreadForUser(n, profile.uid)
      );
      items.forEach((n) => seenNotifIdsRef.current.add(n.notifId));

      if (newestUnread) {
        setLiveNotifToast(newestUnread);
      }
    });

    return () => unsub();
  }, [isLiveFirebaseSession, profile]);

  useEffect(() => {
    const onLiveActivity = (ev: Event) => {
      const detail = (ev as CustomEvent<TickerActivity>).detail;
      if (!detail) return;
      setActionToast(detail);
    };
    window.addEventListener("ripple-live-activity", onLiveActivity);
    return () =>
      window.removeEventListener("ripple-live-activity", onLiveActivity);
  }, []);

  useEffect(() => {
    if (!actionToast) return undefined;
    const timer = window.setTimeout(() => setActionToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [actionToast]);

  useEffect(() => {
    if (!liveNotifToast) return undefined;
    const timer = window.setTimeout(() => setLiveNotifToast(null), 5500);
    return () => window.clearTimeout(timer);
  }, [liveNotifToast]);

  const unreadNotifications = useMemo(
    () =>
      notifications.filter((n) => isNotificationUnreadForUser(n, profile?.uid)),
    [notifications, profile?.uid]
  );

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.allowedRoles || item.allowedRoles.includes(activeRole)
  );

  const handleSignOut = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const handleRoleUpgradeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingReq(true);
    setReqError("");
    setReqFeedback("");
    try {
      await submitAccessRequest({
        requestedRole: reqRole,
        requestedTeamId: reqTeamId,
        note:
          reqNote.trim() ||
          `Requesting upgrade from ${activeRole} to ${reqRole}.`,
      });
      setReqFeedback(
        `Request for ${reqRole} access submitted. An admin can approve it in /admin.`
      );
      setReqNote("");
      emitLiveToast({
        teamName: "Role Request Sent",
        teamColor: "#F59E0B",
        message: `Submitted request for ${reqRole} access to leadership.`,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch (err: any) {
      const msg = err?.message || "Failed to submit role request.";
      setReqError(msg);
      emitLiveToast({
        teamName: "Role Request Error",
        teamColor: "#F43F5E",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleCheckRoleApproval = async () => {
    setRefreshingRole(true);
    try {
      await refreshAuthStatus();
      emitLiveToast({
        teamName: "Workspace Sync",
        teamColor: "#06B6D4",
        message: "Refreshed your role and permission status from Firestore.",
        relativeTime: "just now",
        severity: "cyan",
      });
    } finally {
      setRefreshingRole(false);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex obsidian-canvas-bg text-stone-900 dark:text-stone-100">
      <aside
        aria-label="Workspace navigation"
        className={`relative shrink-0 h-full liquid-rail flex flex-col justify-between select-none z-30 transition-[width] duration-200 ease-out ${
          collapsed ? "w-[74px] px-3 py-4" : "w-[232px] px-4 py-5"
        }`}
      >
        {/* Top brand + collapse slide button */}
        <div className="space-y-5">
          <div
            className={`flex items-center ${
              collapsed ? "flex-col gap-2.5" : "justify-between gap-2"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
                <Waves className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              </div>
              {!collapsed && (
                <span className="text-[15px] font-bold tracking-tight text-stone-900 dark:text-white truncate whitespace-nowrap">
                  Ripple
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-900/5 dark:hover:bg-white/[0.07] transition-colors shrink-0"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    `flex items-center rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                      collapsed
                        ? "justify-center h-10 w-full"
                        : "gap-3 px-3 py-2.5"
                    } ${
                      isActive
                        ? "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35"
                        : "text-stone-600 dark:text-stone-300 border border-transparent hover:bg-stone-900/5 dark:hover:bg-white/[0.06] hover:text-stone-900 dark:hover:text-white"
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Bottom Controls: Notifications, Role Upgrade, Theme, User, Sign Out */}
        <div className="space-y-2 border-t border-stone-900/10 dark:border-white/[0.08] pt-3.5">
          <button
            type="button"
            onClick={() => setNotifDrawerOpen((open) => !open)}
            aria-label="Notifications"
            title={
              collapsed
                ? `Notifications (${unreadNotifications.length} unread)`
                : undefined
            }
            data-testid="sidebar-notifications-btn"
            className={`relative w-full flex items-center rounded-xl text-xs font-semibold transition-colors ${
              collapsed ? "justify-center h-10" : "justify-between gap-2.5 px-3 py-2"
            } ${
              notifDrawerOpen || unreadNotifications.length > 0
                ? "bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300"
                : "text-stone-600 dark:text-stone-300 border border-transparent hover:bg-stone-900/5 dark:hover:bg-white/[0.06] hover:text-stone-900 dark:hover:text-white"
            }`}
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Bell className="h-4 w-4 text-amber-500 shrink-0" />
              {!collapsed && (
                <span className="truncate whitespace-nowrap">
                  Notifications
                </span>
              )}
            </span>
            {unreadNotifications.length > 0 && (
              <span
                className={`font-mono text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-amber-500 text-stone-950 leading-none ${
                  collapsed ? "absolute -top-1 -right-1" : ""
                }`}
              >
                {unreadNotifications.length}
              </span>
            )}
          </button>

          {!isDemoSession && activeRole !== "admin" && (
            <button
              type="button"
              onClick={() => {
                setReqFeedback("");
                setReqError("");
                setRoleModalOpen(true);
              }}
              title={
                collapsed
                  ? pendingRequest
                    ? `Pending ${pendingRequest.requestedRole} request`
                    : "Request Role Upgrade"
                  : undefined
              }
              className={`w-full flex items-center rounded-xl text-xs font-semibold transition-colors ${
                collapsed ? "justify-center h-10" : "gap-2.5 px-3 py-2"
              } ${
                pendingRequest
                  ? "bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300"
                  : "text-stone-600 dark:text-stone-300 hover:bg-stone-900/5 dark:hover:bg-white/[0.06] hover:text-stone-900 dark:hover:text-white"
              }`}
            >
              {pendingRequest ? (
                <Clock className="h-4 w-4 text-amber-500 shrink-0" />
              ) : (
                <KeyRound className="h-4 w-4 text-amber-500 shrink-0" />
              )}
              {!collapsed && (
                <span className="truncate whitespace-nowrap">
                  {pendingRequest
                    ? `Pending: ${pendingRequest.requestedRole}`
                    : "Request Role"}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            title={isDark ? "Light mode" : "Dark mode"}
            className={`w-full flex items-center rounded-xl text-sm font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-900/5 dark:hover:bg-white/[0.06] hover:text-stone-900 dark:hover:text-white transition-colors ${
              collapsed ? "justify-center h-10" : "gap-2.5 px-3 py-2"
            }`}
          >
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-400 shrink-0" />
            ) : (
              <Moon className="h-4 w-4 text-amber-600 shrink-0" />
            )}
            {!collapsed && (
              <span className="whitespace-nowrap">
                {isDark ? "Light Mode" : "Dark Mode"}
              </span>
            )}
          </button>

          {/* User Profile Block */}
          <div
            className={`flex items-center ${
              collapsed ? "justify-center py-1" : "gap-2.5 px-2 py-1.5"
            }`}
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={profile?.name || "User"}
                referrerPolicy="no-referrer"
                title={collapsed ? `${profile?.name} (${activeRole})` : undefined}
                className="h-8 w-8 rounded-lg border border-amber-500/35 object-cover shrink-0"
              />
            ) : (
              <span
                title={collapsed ? `${profile?.name} (${activeRole})` : undefined}
                className="h-8 w-8 rounded-lg bg-amber-500/15 border border-amber-500/35 font-mono text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0"
              >
                {profile?.initials || "WM"}
              </span>
            )}

            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-stone-900 dark:text-white truncate">
                    {profile?.name || "Member"}
                  </p>
                  {isDemoSession && (
                    <span className="rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
                      Demo
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate capitalize">
                  {activeRole}
                </p>
              </div>
            )}
          </div>

          {isDemoSession && !collapsed && (
            <div className="grid grid-cols-2 gap-1 px-1">
              {(
                [
                  { role: "member", label: "Member" },
                  { role: "manager", label: "Manager" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.role}
                  type="button"
                  data-testid={`switch-demo-${opt.role}`}
                  onClick={() => void signInAsDemo(opt.role)}
                  className={`rounded-lg py-1 text-[10px] font-bold transition-colors ${
                    activeRole === opt.role
                      ? "bg-amber-500 text-stone-950"
                      : "app-subsurface text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            title={collapsed ? "Sign out" : undefined}
            className={`w-full flex items-center rounded-xl text-sm font-medium text-stone-600 dark:text-stone-300 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-300 transition-colors ${
              collapsed ? "justify-center h-10" : "gap-2.5 px-3 py-2"
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="whitespace-nowrap">Sign Out</span>}
          </button>
        </div>
      </aside>

      <main className="flex-1 h-full min-w-0 overflow-y-auto relative">
        <Outlet />
      </main>

      {/* Global Action Confirmation & Error Popup Toast */}
      <AnimatePresence>
        {actionToast && (
          <motion.div
            key={actionToast.id}
            role="status"
            aria-live="polite"
            data-testid="global-confirmation-toast"
            initial={{ y: -20, opacity: 0, scale: 0.96 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: -16, opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            className={`fixed top-5 right-5 z-[60] liquid-glass rounded-2xl pl-5 pr-3.5 py-3.5 max-w-sm shadow-2xl border ${
              actionToast.severity === "crimson"
                ? "border-rose-500/45"
                : actionToast.severity === "amber"
                ? "border-amber-500/45"
                : actionToast.severity === "emerald"
                ? "border-emerald-500/45"
                : "border-cyan-500/45"
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${
                actionToast.severity === "emerald"
                  ? "bg-emerald-500"
                  : actionToast.severity === "crimson"
                  ? "bg-rose-500"
                  : actionToast.severity === "amber"
                  ? "bg-amber-500"
                  : "bg-cyan-500"
              }`}
            />
            <div className="flex items-start gap-2.5">
              {actionToast.severity === "crimson" ? (
                <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    actionToast.severity === "amber"
                      ? "text-amber-500"
                      : actionToast.severity === "cyan"
                      ? "text-cyan-500"
                      : "text-emerald-500"
                  }`}
                />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`text-[11px] font-bold uppercase tracking-wider ${
                    actionToast.severity === "crimson"
                      ? "text-rose-600 dark:text-rose-400"
                      : actionToast.severity === "amber"
                      ? "text-amber-700 dark:text-amber-400"
                      : actionToast.severity === "cyan"
                      ? "text-cyan-700 dark:text-cyan-300"
                      : "text-emerald-700 dark:text-emerald-400"
                  }`}
                >
                  {actionToast.teamName}
                </p>
                <p className="text-xs font-medium text-stone-900 dark:text-white leading-snug mt-0.5 break-words">
                  {actionToast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActionToast(null)}
                aria-label="Dismiss confirmation"
                className="rounded-lg p-1 text-stone-400 hover:text-stone-900 dark:hover:text-white shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Real-Time Notification Toast */}
      {liveNotifToast && (
        <button
          type="button"
          onClick={() => {
            if (profile?.uid) {
              void markNotificationRead(liveNotifToast.notifId, profile.uid);
            }
            const targetRoute = liveNotifToast.route || "/command";
            setLiveNotifToast(null);
            navigate(targetRoute);
          }}
          className="fixed bottom-5 right-5 z-50 text-left liquid-glass rounded-2xl pl-5 pr-4 py-3.5 max-w-sm shadow-2xl border border-amber-500/35 hover:border-amber-400 transition-colors"
        >
          <span
            aria-hidden="true"
            className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${
              liveNotifToast.severity === "emerald"
                ? "bg-emerald-500"
                : liveNotifToast.severity === "crimson"
                ? "bg-rose-500"
                : liveNotifToast.severity === "amber"
                ? "bg-amber-500"
                : "bg-cyan-500"
            }`}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {liveNotifToast.title}
            </span>
            <span className="font-mono text-[10px] text-stone-400">
              just now
            </span>
          </div>
          <p className="text-xs font-medium text-stone-900 dark:text-white leading-snug mt-1">
            {liveNotifToast.message}
          </p>
        </button>
      )}

      {/* Real-Time Notifications Slide-Over Drawer */}
      {notifDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs">
          <div className="w-full max-w-md h-full liquid-glass border-l border-stone-900/10 dark:border-white/10 p-5 flex flex-col justify-between gap-4 overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-stone-900/10 dark:border-white/10 pb-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-amber-500" />
                  <h2 className="text-base font-bold text-stone-900 dark:text-white">
                    Workspace Notifications
                  </h2>
                  {unreadNotifications.length > 0 && (
                    <span className="font-mono text-[11px] font-bold text-amber-600 dark:text-amber-400">
                      ({unreadNotifications.length} unread)
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  {activeRole === "admin" || activeRole === "manager"
                    ? "User acceptances, role requests & team completions"
                    : "New decisions, team additions & role updates from leadership"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNotifDrawerOpen(false)}
                aria-label="Close notifications"
                className="rounded-lg p-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {unreadNotifications.length > 0 && profile?.uid && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    void markAllNotificationsRead(
                      unreadNotifications.map((n) => n.notifId),
                      profile.uid
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl app-subsurface px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-amber-500/45"
                >
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Mark all read</span>
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {notifications.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 dark:border-white/15 py-12 px-5 text-center space-y-2">
                  <Bell className="h-6 w-6 text-stone-400 mx-auto" />
                  <p className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                    No notifications yet
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
                    {activeRole === "admin" || activeRole === "manager"
                      ? "You will be notified immediately when users accept ripples, complete tasks, or request roles."
                      : "You will be notified immediately when leadership adds decisions, adds members, or updates your role."}
                  </p>
                </div>
              ) : (
                notifications.map((n) => {
                  const isUnread = isNotificationUnreadForUser(n, profile?.uid);
                  const dual = formatDualTimestamp(n.createdAt);
                  return (
                    <button
                      key={n.notifId}
                      type="button"
                      onClick={() => {
                        if (profile?.uid && isUnread) {
                          void markNotificationRead(n.notifId, profile.uid);
                        }
                        setNotifDrawerOpen(false);
                        navigate(n.route || "/command");
                      }}
                      className={`w-full text-left rounded-xl p-3.5 border transition-colors space-y-1.5 ${
                        isUnread
                          ? "bg-amber-500/10 border-amber-500/40"
                          : "app-subsurface border-transparent hover:border-stone-400/30 dark:hover:border-white/15"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-900 dark:text-white">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              n.severity === "emerald"
                                ? "bg-emerald-500"
                                : n.severity === "crimson"
                                ? "bg-rose-500"
                                : n.severity === "amber"
                                ? "bg-amber-500"
                                : "bg-cyan-500"
                            }`}
                          />
                          {n.title}
                        </span>
                        <span className="font-mono text-[10px] text-stone-500 dark:text-stone-400">
                          {dual.utc.slice(0, 16)}
                        </span>
                      </div>
                      <p className="text-xs text-stone-700 dark:text-stone-200 leading-snug">
                        {n.message}
                      </p>
                      <div className="flex items-center justify-between text-[10px] font-mono text-stone-500 dark:text-stone-400">
                        <span>
                          By {n.actorName} ({n.actorRole})
                        </span>
                        {isUnread && (
                          <span className="text-amber-600 dark:text-amber-400 font-bold uppercase">
                            Unread
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Role Upgrade Request Modal */}
      {roleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="w-full max-w-md liquid-glass rounded-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-stone-900 dark:text-white">
                  Request Role Permission
                </h2>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  Current role:{" "}
                  <span className="font-mono uppercase font-semibold text-amber-600 dark:text-amber-400">
                    {activeRole}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRoleModalOpen(false)}
                aria-label="Close role dialog"
                className="rounded-lg p-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pendingRequest && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="text-amber-900 dark:text-amber-200">
                  <span className="font-semibold">Pending request:</span>{" "}
                  <span className="font-mono uppercase">
                    {pendingRequest.requestedRole}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={refreshingRole}
                  onClick={handleCheckRoleApproval}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 px-2.5 py-1 font-semibold text-amber-800 dark:text-amber-200"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${refreshingRole ? "animate-spin" : ""}`}
                  />
                  <span>Check</span>
                </button>
              </div>
            )}

            <form onSubmit={handleRoleUpgradeSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Desired Role
                  </label>
                  <select
                    value={reqRole}
                    onChange={(e) => setReqRole(e.target.value as UserRole)}
                    className="w-full rounded-xl app-input px-3 py-2 text-sm font-medium focus:border-amber-500 focus:outline-none"
                  >
                    <option value="manager">Manager</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Team
                  </label>
                  <select
                    value={reqTeamId}
                    onChange={(e) => setReqTeamId(e.target.value)}
                    className="w-full rounded-xl app-input px-3 py-2 text-sm font-medium focus:border-amber-500 focus:outline-none"
                  >
                    {DEFAULT_TEAMS.map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Reason for Administrator
                </label>
                <textarea
                  rows={3}
                  value={reqNote}
                  onChange={(e) => setReqNote(e.target.value)}
                  placeholder="Explain why you need Manager or Admin access..."
                  className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                />
              </div>

              {reqFeedback && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{reqFeedback}</span>
                </div>
              )}

              {reqError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
                  {reqError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRoleModalOpen(false)}
                  className="rounded-xl app-subsurface px-4 py-2 text-xs font-semibold text-stone-700 dark:text-stone-300"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submittingReq}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-stone-950 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {submittingReq ? "Sending..." : "Submit Request"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
