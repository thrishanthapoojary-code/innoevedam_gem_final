import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import type { User as FirebaseUser } from "firebase/auth";
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from "./firebase";
import {
  buildSeedStore,
  computeCompletionPct,
  emitLiveToast,
  type AccessRequestRecord,
  type AdminIntegrationKeyRecord,
  type AuditLogEntry,
  type DecisionLifecycle,
  type DecisionRecord,
  type NotificationCategory,
  type NotificationRecipientScope,
  type NotificationRecord,
  type RippleNodeRecord,
  type TeamRecord,
  type UserRole,
  type WorkspaceUser,
} from "../data/seedData";
import {
  DEFAULT_GEMINI_ENGINE_CONFIG,
  isNotificationVisibleToUser,
  resolveOnboardingRolePlan,
  validateGeminiEngineConfig,
  type GeminiEngineConfig,
} from "./workspaceRules";

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === "object" && val !== null && "toDate" in val) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

export function sanitizeId(raw: string, maxLen = 96): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, maxLen);
  return cleaned || `id_${Date.now().toString(36)}`;
}

function clamp(val: unknown, maxLen: number, fallback = ""): string {
  if (typeof val !== "string") return fallback;
  return val.trim().slice(0, maxLen) || fallback;
}

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  if (parts.length === 0) return "WU";
  return parts
    .map((p) => p[0]?.toUpperCase() || "")
    .join("")
    .slice(0, 4);
}

async function sha256Short(input: string): Promise<string> {
  try {
    const data = new TextEncoder().encode(input);
    const hashBuf = await crypto.subtle.digest("SHA-256", data);
    const hex = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return `sha256:${hex.slice(0, 24)}`;
  } catch {
    return `fp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function maskSecretKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
  }
  if (trimmed.length >= 4) {
    return `${trimmed.slice(0, 2)}••••••`;
  }
  return "key_••••••";
}

function notifyStoreUpdated() {
  window.dispatchEvent(new CustomEvent("ripple-store-updated"));
}

function requireDb() {
  if (!db) {
    throw new Error("Firestore is not initialized.");
  }
  return db;
}

async function writeAuditLog(
  actor: WorkspaceUser,
  action: string,
  category: AuditLogEntry["category"],
  targetId: string,
  summary: string
): Promise<void> {
  const firestore = requireDb();
  const logId = sanitizeId(
    `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );
  const path = `audit_logs/${logId}`;
  try {
    await setDoc(doc(firestore, "audit_logs", logId), {
      logId,
      action: clamp(action, 80, "WORKSPACE_EVENT"),
      category,
      actorUid: sanitizeId(actor.uid, 128),
      actorEmail: clamp(actor.email, 254, "system@ripple.ai"),
      actorRole: actor.role,
      targetId: clamp(targetId, 128, "workspace"),
      summary: clamp(summary, 500, action),
      timestamp: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

async function writeNotification(input: {
  actor: { uid: string; name: string; role: UserRole };
  category: NotificationCategory;
  recipientScope: NotificationRecipientScope;
  recipientUid?: string;
  targetTeamIds?: string[];
  title: string;
  message: string;
  severity: "cyan" | "amber" | "emerald" | "crimson";
  route: string;
  targetId: string;
}): Promise<void> {
  const firestore = requireDb();
  const notifId = sanitizeId(
    `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    128
  );
  const actorUid = sanitizeId(input.actor.uid, 128);
  const path = `notifications/${notifId}`;
  const payload: Record<string, unknown> = {
    notifId,
    category: input.category,
    recipientScope: input.recipientScope,
    targetTeamIds: (input.targetTeamIds || [])
      .map((t) => sanitizeId(String(t), 64))
      .slice(0, 30),
    actorUid,
    actorName: clamp(input.actor.name, 120, "Workspace User"),
    actorRole: input.actor.role,
    title: clamp(input.title, 140, "Workspace Update"),
    message: clamp(input.message, 500, "Workspace update"),
    severity: input.severity,
    route: clamp(input.route, 128, "/command"),
    targetId: clamp(input.targetId, 128, "workspace"),
    readBy: [actorUid],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.recipientUid) {
    payload.recipientUid = sanitizeId(input.recipientUid, 128);
  }
  try {
    await setDoc(doc(firestore, "notifications", notifId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

function mapUserDoc(data: Record<string, any>, fallbackUid: string): WorkspaceUser {
  return {
    uid: String(data.uid || fallbackUid),
    email: String(data.email || ""),
    name: String(data.name || "Workspace User"),
    initials: String(data.initials || "WU"),
    title: String(data.title || "Member"),
    role: (data.role as UserRole) || "member",
    teamId: String(data.teamId || "team_product_ops"),
    status: (data.status as WorkspaceUser["status"]) || "active",
    photoURL: typeof data.photoURL === "string" ? data.photoURL : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapTeamDoc(data: Record<string, any>, id: string): TeamRecord {
  return {
    teamId: String(data.teamId || id),
    name: String(data.name || id),
    shortCode: String(data.shortCode || "TM"),
    lead: String(data.lead || "Team Lead"),
    leadTitle: String(data.leadTitle || "Lead"),
    initials: String(data.initials || "TL"),
    sla: String(data.sla || "Standard"),
    headcount: Number(data.headcount || 12),
    color: String(data.color || "#06B6D4"),
    dependencies: Array.isArray(data.dependencies) ? data.dependencies : [],
    confidentialFields: Array.isArray(data.confidentialFields)
      ? data.confidentialFields
      : [],
  };
}

function mapDecisionDoc(data: Record<string, any>, id: string): DecisionRecord {
  return {
    decisionId: String(data.decisionId || id),
    title: String(data.title || "Untitled Decision"),
    summary: String(data.summary || ""),
    status: (data.status as DecisionLifecycle) || "draft",
    ownerId: String(data.ownerId || ""),
    ownerTeamId: String(data.ownerTeamId || "team_product_ops"),
    isConfidential: Boolean(data.isConfidential),
    classification: data.classification || "SCOPED TEAM",
    blastRadiusScore: Number(data.blastRadiusScore || 50),
    blastRadiusLabel: String(data.blastRadiusLabel || "Multi-Team Impact"),
    affectedHeadcount: Number(data.affectedHeadcount || 0),
    financialExposure: String(data.financialExposure || "Standard"),
    slaExposure: String(data.slaExposure || "Standard"),
    aiRecommendation:
      typeof data.aiRecommendation === "string" ? data.aiRecommendation : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    approvedAt: data.approvedAt || null,
    reversedAt: data.reversedAt || null,
  };
}

function mapRippleNodeDoc(data: Record<string, any>, id: string): RippleNodeRecord {
  return {
    nodeId: String(data.nodeId || id),
    decisionId: String(data.decisionId || ""),
    targetTeamId: String(data.targetTeamId || "team_core_platform"),
    orderHop: Number(data.orderHop) === 2 ? 2 : 1,
    consequence: String(data.consequence || ""),
    redactedConsequence: String(data.redactedConsequence || ""),
    actionItem: String(data.actionItem || ""),
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
    ownerName: String(data.ownerName || "Team Lead"),
    dueDate: String(data.dueDate || ""),
    slaCountdown: String(data.slaCountdown || "T-07d 00h"),
    acknowledged: Boolean(data.acknowledged),
    blocked: Boolean(data.blocked),
    blockerReason:
      typeof data.blockerReason === "string" && data.blockerReason
        ? data.blockerReason
        : undefined,
    visibility: data.visibility === "need_to_know" ? "need_to_know" : "org_wide",
    reversalStep: String(data.reversalStep || ""),
    reversalPlaybook: Array.isArray(data.reversalPlaybook)
      ? data.reversalPlaybook
      : [],
    status: data.status || "pending",
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapAccessRequestDoc(
  data: Record<string, any>,
  id: string
): AccessRequestRecord {
  return {
    requestId: String(data.requestId || id),
    requesterUid: String(data.requesterUid || ""),
    email: String(data.email || ""),
    name: String(data.name || "Applicant"),
    requestedTeamId: String(data.requestedTeamId || "team_product_ops"),
    requestedRole: (data.requestedRole as UserRole) || "member",
    note: String(data.note || ""),
    status: data.status || "pending",
    reviewedBy: typeof data.reviewedBy === "string" ? data.reviewedBy : undefined,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapAuditDoc(data: Record<string, any>, id: string): AuditLogEntry {
  return {
    logId: String(data.logId || id),
    action: String(data.action || "EVENT"),
    category: data.category || "governance",
    actorUid: typeof data.actorUid === "string" ? data.actorUid : undefined,
    actorEmail: String(data.actorEmail || ""),
    actorRole: (data.actorRole as UserRole) || "member",
    targetId: String(data.targetId || ""),
    summary: String(data.summary || ""),
    timestamp: toIso(data.timestamp),
  };
}

function mapIntegrationDoc(
  data: Record<string, any>,
  id: string
): AdminIntegrationKeyRecord {
  return {
    keyId: String(data.keyId || id),
    label: String(data.label || "API Key"),
    provider: String(data.provider || "Custom"),
    environment: data.environment || "production",
    keyPreview: String(data.keyPreview || "••••"),
    fingerprint: String(data.fingerprint || ""),
    status: data.status === "revoked" ? "revoked" : "active",
    createdBy: String(data.createdBy || ""),
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapNotificationDoc(
  data: Record<string, any>,
  id: string
): NotificationRecord {
  return {
    notifId: String(data.notifId || id),
    category: (data.category as NotificationCategory) || "boss_added_decision",
    recipientScope: (data.recipientScope as NotificationRecipientScope) || "users",
    recipientUid:
      typeof data.recipientUid === "string" && data.recipientUid
        ? data.recipientUid
        : undefined,
    targetTeamIds: Array.isArray(data.targetTeamIds) ? data.targetTeamIds : [],
    actorUid: String(data.actorUid || ""),
    actorName: String(data.actorName || "Workspace User"),
    actorRole: (data.actorRole as UserRole) || "member",
    title: String(data.title || "Workspace Notification"),
    message: String(data.message || ""),
    severity:
      data.severity === "amber" ||
      data.severity === "emerald" ||
      data.severity === "crimson"
        ? data.severity
        : "cyan",
    route: String(data.route || "/command"),
    targetId: String(data.targetId || ""),
    readBy: Array.isArray(data.readBy) ? data.readBy : [],
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

export function subscribeToNotifications(
  viewer: WorkspaceUser,
  onChange: (items: NotificationRecord[]) => void
): () => void {
  const firestore = db;
  if (!firestore || !viewer?.uid) {
    onChange([]);
    return () => {};
  }
  const byId = new Map<string, NotificationRecord>();
  const publish = () => {
    const items = Array.from(byId.values())
      .filter((n) => isNotificationVisibleToUser(n, viewer))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 40);
    onChange(items);
  };

  if (viewer.role === "admin" || viewer.role === "manager") {
    const q = query(
      collection(firestore, "notifications"),
      where("notifId", ">=", "")
    );
    return onSnapshot(
      q,
      (snap) => {
        byId.clear();
        snap.docs.forEach((d) => byId.set(d.id, mapNotificationDoc(d.data(), d.id)));
        publish();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, "notifications");
      }
    );
  }

  const uid = sanitizeId(viewer.uid, 128);
  const qOrg = query(
    collection(firestore, "notifications"),
    where("recipientScope", "==", "users")
  );
  const qDirect = query(
    collection(firestore, "notifications"),
    where("recipientScope", "==", "user"),
    where("recipientUid", "==", uid)
  );

  const unsubOrg = onSnapshot(
    qOrg,
    (snap) => {
      for (const [k, v] of byId.entries()) {
        if (v.recipientScope === "users") byId.delete(k);
      }
      snap.docs.forEach((d) => byId.set(d.id, mapNotificationDoc(d.data(), d.id)));
      publish();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, "notifications");
    }
  );

  const unsubDirect = onSnapshot(
    qDirect,
    (snap) => {
      for (const [k, v] of byId.entries()) {
        if (v.recipientScope === "user") byId.delete(k);
      }
      snap.docs.forEach((d) => byId.set(d.id, mapNotificationDoc(d.data(), d.id)));
      publish();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, "notifications");
    }
  );

  return () => {
    unsubOrg();
    unsubDirect();
  };
}

export async function markNotificationRead(
  notifId: string,
  viewerUid: string
): Promise<void> {
  const firestore = requireDb();
  const safeId = sanitizeId(notifId, 128);
  const safeUid = sanitizeId(viewerUid, 128);
  try {
    await updateDoc(doc(firestore, "notifications", safeId), {
      readBy: arrayUnion(safeUid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${safeId}`);
  }
}

export async function markAllNotificationsRead(
  notifIds: string[],
  viewerUid: string
): Promise<void> {
  if (notifIds.length === 0) return;
  const firestore = requireDb();
  const safeUid = sanitizeId(viewerUid, 128);
  const batch = writeBatch(firestore);
  notifIds.slice(0, 40).forEach((id) => {
    const safeId = sanitizeId(id, 128);
    batch.update(doc(firestore, "notifications", safeId), {
      readBy: arrayUnion(safeUid),
      updatedAt: serverTimestamp(),
    });
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, "notifications");
  }
}

// ---------------------------------------------------------------------------
// Auth Bootstrap & Onboarding
// Every verified Google / Gmail user gets immediate active "member" access.
// Selecting Manager or Admin queues a role-upgrade request in /admin.
// ---------------------------------------------------------------------------
export interface OnboardingSelection {
  requestedRole?: UserRole;
  requestedTeamId?: string;
  note?: string;
}

export interface BootstrapResult {
  profile: WorkspaceUser | null;
  pendingRequest: AccessRequestRecord | null;
  needsAccessRequest: boolean;
}

export async function bootstrapFirebaseUser(
  fbUser: FirebaseUser,
  onboardingChoice?: OnboardingSelection
): Promise<BootstrapResult> {
  const firestore = requireDb();
  const uid = sanitizeId(fbUser.uid, 128);
  const email = (fbUser.email || "").trim().toLowerCase();
  const displayName = clamp(
    fbUser.displayName || email.split("@")[0] || "Workspace Member",
    120,
    "Workspace Member"
  );
  const chosenTeamId = sanitizeId(
    onboardingChoice?.requestedTeamId || "team_product_ops",
    64
  );

  // 1. Check direct user document /users/{uid}
  let userSnap;
  try {
    userSnap = await getDoc(doc(firestore, "users", uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  // 2. Check /admins/{uid} marker
  let isMarkedAdmin =
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() && Boolean(fbUser.emailVerified);
  if (!isMarkedAdmin) {
    try {
      const adminSnap = await getDoc(doc(firestore, "admins", uid));
      isMarkedAdmin = adminSnap.exists();
    } catch {
      isMarkedAdmin = false;
    }
  }

  const existingRole: UserRole | null = isMarkedAdmin
    ? "admin"
    : userSnap.exists()
    ? mapUserDoc(userSnap.data(), uid).role
    : null;

  const rolePlan = resolveOnboardingRolePlan({
    email,
    emailVerified: Boolean(fbUser.emailVerified),
    bootstrappedAdminEmail: BOOTSTRAPPED_ADMIN_EMAIL,
    selectedRole: onboardingChoice?.requestedRole,
    existingRole,
  });

  // 3. Bootstrapped owner admin: auto-provision /admins/{uid}, /users/{uid}, and initial workspace seed
  if (rolePlan.assignedRole === "admin" && !userSnap.exists()) {
    const existingAdminSnap = await getDoc(doc(firestore, "admins", uid)).catch(
      () => null
    );
    const batch = writeBatch(firestore);
    if (!existingAdminSnap?.exists()) {
      batch.set(doc(firestore, "admins", uid), {
        uid,
        email,
        grantedBy: "bootstrap_owner",
        createdAt: serverTimestamp(),
      });
    }
    batch.set(doc(firestore, "users", uid), {
      uid,
      email,
      name: displayName,
      initials: deriveInitials(displayName),
      title: "Workspace Owner & Admin",
      role: "admin",
      teamId: chosenTeamId,
      status: "active",
      ...(fbUser.photoURL ? { photoURL: clamp(fbUser.photoURL, 512) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
    } catch (err) {
      const retrySnap = await getDoc(doc(firestore, "users", uid)).catch(() => null);
      if (!retrySnap?.exists()) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      }
    }
    userSnap = await getDoc(doc(firestore, "users", uid));
  }

  if (rolePlan.assignedRole === "admin") {
    const adminProfile = userSnap.exists()
      ? mapUserDoc(userSnap.data(), uid)
      : {
          uid,
          email,
          name: displayName,
          initials: deriveInitials(displayName),
          title: "Workspace Owner & Admin",
          role: "admin" as UserRole,
          teamId: chosenTeamId,
          status: "active" as const,
        };

    await ensureSeededIfEmpty(adminProfile);
    // Sync stored Gemini config to backend on admin boot
    void syncFirestoreAiConfigToServer();

    return {
      profile: { ...adminProfile, role: "admin", status: "active" },
      pendingRequest: null,
      needsAccessRequest: false,
    };
  }

  // 4. Existing user profile in Firestore
  if (userSnap.exists()) {
    const mapped = mapUserDoc(userSnap.data(), uid);
    if (mapped.status === "disabled") {
      return {
        profile: mapped,
        pendingRequest: null,
        needsAccessRequest: true,
      };
    }

    // If user selected a higher role on login, queue/update a role-upgrade request
    if (rolePlan.requestedRoleToQueue) {
      const upgradedReq = await submitAccessRequestToFirestore(fbUser, {
        requestedTeamId: chosenTeamId || mapped.teamId,
        requestedRole: rolePlan.requestedRoleToQueue,
        note:
          onboardingChoice?.note ||
          `Requesting role upgrade from ${mapped.role} to ${rolePlan.requestedRoleToQueue}.`,
      });
      return {
        profile: mapped,
        pendingRequest: upgradedReq,
        needsAccessRequest: false,
      };
    }

    // Check if there is an existing pending role-upgrade request
    let pendingReq: AccessRequestRecord | null = null;
    try {
      const reqSnap = await getDoc(doc(firestore, "access_requests", uid));
      if (reqSnap.exists()) {
        const parsed = mapAccessRequestDoc(reqSnap.data(), uid);
        if (parsed.status === "pending") {
          pendingReq = parsed;
        }
      }
    } catch {
      pendingReq = null;
    }

    // Keep backend Gemini config synchronized for every active workspace member
    void syncFirestoreAiConfigToServer();

    return {
      profile: mapped,
      pendingRequest: pendingReq,
      needsAccessRequest: mapped.status !== "active",
    };
  }

  // 5. Check if an admin pre-added this email in /users
  let preInvitedTeam = chosenTeamId;
  if (email && fbUser.emailVerified) {
    try {
      const emailMatches = await getDocs(
        query(collection(firestore, "users"), where("email", "==", email))
      );
      const activeInvite = emailMatches.docs
        .map((d) => mapUserDoc(d.data(), d.id))
        .find((u) => u.status === "active");
      if (activeInvite) {
        if (activeInvite.teamId) preInvitedTeam = activeInvite.teamId;
      }
    } catch {
      // fall through to automatic member provisioning
    }
  }

  // 6. Auto-provision active pre-assigned "member" profile for ANY verified Google account
  const existingReqSnap = rolePlan.requestedRoleToQueue
    ? await getDoc(doc(firestore, "access_requests", uid)).catch(() => null)
    : null;

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, "users", uid), {
    uid,
    email,
    name: displayName,
    initials: deriveInitials(displayName),
    title: "Workspace Member",
    role: "member",
    teamId: preInvitedTeam,
    status: "active",
    ...(fbUser.photoURL ? { photoURL: clamp(fbUser.photoURL, 512) } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (rolePlan.requestedRoleToQueue) {
    const reqNote = clamp(
      onboardingChoice?.note ||
        `Requested ${rolePlan.requestedRoleToQueue} permissions during Google sign-in.`,
      500
    );
    if (existingReqSnap?.exists()) {
      batch.update(doc(firestore, "access_requests", uid), {
        requestedTeamId: preInvitedTeam,
        requestedRole: rolePlan.requestedRoleToQueue,
        note: reqNote,
        status: "pending",
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(firestore, "access_requests", uid), {
        requestId: uid,
        requesterUid: uid,
        email,
        name: displayName,
        requestedTeamId: preInvitedTeam,
        requestedRole: rolePlan.requestedRoleToQueue,
        note: reqNote,
        status: "pending",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    // Recover cleanly if a concurrent tab created /users/{uid} at the same instant
    const existingCheck = await getDoc(doc(firestore, "users", uid)).catch(() => null);
    if (!existingCheck?.exists()) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }

  const savedUser = await getDoc(doc(firestore, "users", uid));
  const savedProfile = savedUser.exists()
    ? mapUserDoc(savedUser.data(), uid)
    : {
        uid,
        email,
        name: displayName,
        initials: deriveInitials(displayName),
        title: "Workspace Member",
        role: "member" as UserRole,
        teamId: preInvitedTeam,
        status: "active" as const,
      };

  let savedRequest: AccessRequestRecord | null = null;
  if (rolePlan.requestedRoleToQueue) {
    try {
      const reqSnap = await getDoc(doc(firestore, "access_requests", uid));
      if (reqSnap.exists()) {
        savedRequest = mapAccessRequestDoc(reqSnap.data(), uid);
      }
    } catch {
      savedRequest = null;
    }
  }

  if (savedRequest) {
    await writeNotification({
      actor: {
        uid: savedProfile.uid,
        name: savedProfile.name,
        role: savedProfile.role,
      },
      category: "user_request",
      recipientScope: "boss",
      targetTeamIds: [preInvitedTeam],
      title: "New Role Request",
      message: `${savedProfile.name} requested ${savedRequest.requestedRole} access in ${preInvitedTeam}.`,
      severity: "amber",
      route: "/admin",
      targetId: uid,
    }).catch(() => undefined);
  }

  void syncFirestoreAiConfigToServer();

  return {
    profile: savedProfile,
    pendingRequest: savedRequest,
    needsAccessRequest: false,
  };
}

export async function submitAccessRequestToFirestore(
  fbUser: FirebaseUser,
  input: { requestedTeamId: string; requestedRole: UserRole; note: string }
): Promise<AccessRequestRecord> {
  const firestore = requireDb();
  const uid = sanitizeId(fbUser.uid, 128);
  const email = clamp(fbUser.email || "", 254, "member@ripple.ai").toLowerCase();
  const name = clamp(
    fbUser.displayName || email.split("@")[0] || "Workspace Member",
    120,
    "Workspace Member"
  );
  const requestedTeamId = sanitizeId(input.requestedTeamId || "team_product_ops", 64);
  const requestedRole: UserRole =
    input.requestedRole === "manager" || input.requestedRole === "admin"
      ? input.requestedRole
      : "member";
  const note = clamp(
    input.note || `Requesting ${requestedRole} role permissions.`,
    500
  );

  const reqRef = doc(firestore, "access_requests", uid);
  const existingReq = await getDoc(reqRef).catch(() => null);

  try {
    if (existingReq && existingReq.exists()) {
      await updateDoc(reqRef, {
        requestedTeamId,
        requestedRole,
        note,
        status: "pending",
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(reqRef, {
        requestId: uid,
        requesterUid: uid,
        email,
        name,
        requestedTeamId,
        requestedRole,
        note,
        status: "pending",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `access_requests/${uid}`);
  }

  await writeNotification({
    actor: { uid, name, role: "member" },
    category: "user_request",
    recipientScope: "boss",
    targetTeamIds: [requestedTeamId],
    title: "New Role Request",
    message: `${name} requested ${requestedRole} access for ${requestedTeamId}.`,
    severity: "amber",
    route: "/admin",
    targetId: uid,
  }).catch(() => undefined);

  const saved = await getDoc(reqRef);
  return mapAccessRequestDoc(saved.data() || {}, uid);
}

export async function syncFirestoreAiConfigToServer(): Promise<GeminiEngineConfig> {
  try {
    const firestore = requireDb();
    const snap = await getDoc(doc(firestore, "workspace_settings", "ai_config"));
    const cfg = snap.exists()
      ? validateGeminiEngineConfig(snap.data())
      : DEFAULT_GEMINI_ENGINE_CONFIG;
    await fetch("/api/ai/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cfg),
    }).catch(() => undefined);
    return cfg;
  } catch {
    return DEFAULT_GEMINI_ENGINE_CONFIG;
  }
}

// ---------------------------------------------------------------------------
// Seed / Reset Firestore Database (Admin only)
// ---------------------------------------------------------------------------
export async function ensureSeededIfEmpty(admin: WorkspaceUser): Promise<void> {
  const firestore = requireDb();
  try {
    const [teamSnap, decSnap, nodeSnap] = await Promise.all([
      getDocs(collection(firestore, "teams")),
      getDocs(collection(firestore, "decisions")),
      getDocs(collection(firestore, "ripple_nodes")),
    ]);
    if (teamSnap.empty || decSnap.empty || nodeSnap.empty) {
      await seedFirestoreDatabase(admin);
    }
  } catch {
  }
}

async function getRippleNodeDocOrSeed(
  firestore: ReturnType<typeof requireDb>,
  nodeId: string,
  viewer: WorkspaceUser
) {
  let snap = await getDoc(doc(firestore, "ripple_nodes", nodeId));
  if (!snap.exists() && viewer.role === "admin") {
    await seedFirestoreDatabase(viewer);
    snap = await getDoc(doc(firestore, "ripple_nodes", nodeId));
  }
  if (!snap.exists()) {
    throw new Error(
      "Ripple item is not yet initialized in Cloud Firestore. Ask an Admin to sign in or click Seed Firestore in /admin."
    );
  }
  return snap;
}

export async function seedFirestoreDatabase(admin: WorkspaceUser): Promise<{
  seeded: boolean;
  teamsCreated: number;
  decisionsCreated: number;
  nodesCreated: number;
}> {
  const firestore = requireDb();
  const seed = buildSeedStore();
  const batch = writeBatch(firestore);

  const [existingDecisionsSnap, existingNodesSnap] = await Promise.all([
    getDocs(collection(firestore, "decisions")).catch(() => null),
    getDocs(collection(firestore, "ripple_nodes")).catch(() => null),
  ]);
  const existingDecisionMap = new Map<string, Record<string, any>>();
  existingDecisionsSnap?.docs.forEach((d) =>
    existingDecisionMap.set(d.id, d.data())
  );
  const existingNodeMap = new Map<string, Record<string, any>>();
  existingNodesSnap?.docs.forEach((d) =>
    existingNodeMap.set(d.id, d.data())
  );

  for (const t of seed.teams) {
    const tid = sanitizeId(t.teamId, 64);
    batch.set(doc(firestore, "teams", tid), {
      teamId: tid,
      name: clamp(t.name, 120),
      shortCode: clamp(t.shortCode, 12),
      lead: clamp(t.lead, 120),
      leadTitle: clamp(t.leadTitle, 120),
      initials: clamp(t.initials, 4),
      sla: clamp(t.sla, 80),
      headcount: Math.max(1, Math.round(t.headcount)),
      color: clamp(t.color, 16),
      dependencies: (t.dependencies || []).slice(0, 30),
      confidentialFields: (t.confidentialFields || []).slice(0, 30),
      updatedAt: serverTimestamp(),
    });
  }

  for (const d of seed.decisions) {
    const did = sanitizeId(d.decisionId, 128);
    const existingDec = existingDecisionMap.get(did);
    batch.set(doc(firestore, "decisions", did), {
      decisionId: did,
      title: clamp(d.title, 200),
      summary: clamp(d.summary, 2000),
      status: d.status,
      ownerId: existingDec?.ownerId
        ? sanitizeId(String(existingDec.ownerId), 128)
        : sanitizeId(admin.uid, 128),
      ownerTeamId: sanitizeId(d.ownerTeamId, 64),
      isConfidential: Boolean(d.isConfidential),
      classification: d.classification,
      blastRadiusScore: Math.max(0, Math.min(100, Math.round(d.blastRadiusScore))),
      blastRadiusLabel: clamp(d.blastRadiusLabel, 80),
      affectedHeadcount: Math.max(0, Math.round(d.affectedHeadcount)),
      financialExposure: clamp(d.financialExposure, 160),
      slaExposure: clamp(d.slaExposure, 160),
      approvedAt: d.approvedAt ?? null,
      reversedAt: d.reversedAt ?? null,
      createdAt: existingDec?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const n of seed.nodes) {
    const nid = sanitizeId(n.nodeId, 128);
    const did = sanitizeId(n.decisionId, 128);
    const tid = sanitizeId(n.targetTeamId, 64);
    const existingNode = existingNodeMap.get(nid);
    batch.set(doc(firestore, "ripple_nodes", nid), {
      nodeId: nid,
      decisionId: existingNode?.decisionId
        ? sanitizeId(String(existingNode.decisionId), 128)
        : did,
      targetTeamId: existingNode?.targetTeamId
        ? sanitizeId(String(existingNode.targetTeamId), 64)
        : tid,
      orderHop: n.orderHop === 2 ? 2 : 1,
      consequence: clamp(n.consequence, 1200),
      redactedConsequence: clamp(n.redactedConsequence, 600),
      actionItem: clamp(n.actionItem, 1000),
      tasks: (n.tasks || []).slice(0, 30),
      ownerName: clamp(n.ownerName, 120),
      dueDate: clamp(n.dueDate, 32),
      slaCountdown: clamp(n.slaCountdown, 64),
      acknowledged: Boolean(n.acknowledged),
      blocked: Boolean(n.blocked),
      ...(n.blockerReason ? { blockerReason: clamp(n.blockerReason, 400) } : {}),
      visibility: n.visibility === "need_to_know" ? "need_to_know" : "org_wide",
      reversalStep: clamp(n.reversalStep, 1000),
      reversalPlaybook: (n.reversalPlaybook || []).slice(0, 20),
      status: n.status,
      createdAt: existingNode?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const logId = sanitizeId(`log_seed_${Date.now().toString(36)}`);
  batch.set(doc(firestore, "audit_logs", logId), {
    logId,
    action: "FIRESTORE_WORKSPACE_SEEDED",
    category: "governance",
    actorUid: sanitizeId(admin.uid, 128),
    actorEmail: clamp(admin.email, 254),
    actorRole: admin.role,
    targetId: "firestore_workspace",
    summary: `Initialized Firestore with ${seed.teams.length} teams, ${seed.decisions.length} decisions, and ${seed.nodes.length} ripple tasks`,
    timestamp: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "teams,decisions,ripple_nodes");
  }

  notifyStoreUpdated();
  emitLiveToast({
    teamName: "Firestore Cloud",
    teamColor: "#06B6D4",
    message: `Synced ${seed.teams.length} teams & ${seed.decisions.length} decisions to Firestore • just now`,
    relativeTime: "just now",
    severity: "cyan",
  });

  return {
    seeded: true,
    teamsCreated: seed.teams.length,
    decisionsCreated: seed.decisions.length,
    nodesCreated: seed.nodes.length,
  };
}

// ---------------------------------------------------------------------------
// Need-to-Know Redaction Helper
// ---------------------------------------------------------------------------
function redactNodeForViewer(
  node: RippleNodeRecord,
  decision: DecisionRecord | undefined,
  viewer: WorkspaceUser
): RippleNodeRecord {
  const isPrivileged =
    viewer.role === "admin" ||
    viewer.teamId === node.targetTeamId ||
    (decision && viewer.teamId === decision.ownerTeamId);
  const shouldRedact =
    Boolean(decision?.isConfidential) &&
    node.visibility === "need_to_know" &&
    !isPrivileged;

  return {
    ...node,
    consequence: shouldRedact ? node.redactedConsequence : node.consequence,
    isRedacted: shouldRedact,
    completionPct: computeCompletionPct(node),
    decisionTitle: decision?.title,
    decisionStatus: decision?.status,
    decisionClassification: decision?.classification,
  };
}

// ---------------------------------------------------------------------------
// Unified Firestore Request Router
// ---------------------------------------------------------------------------
export async function handleFirestoreApiRequest(
  path: string,
  options: RequestInit,
  viewer: WorkspaceUser
): Promise<any> {
  const firestore = requireDb();
  const method = (options.method || "GET").toUpperCase();
  const normalized = (path.startsWith("/") ? path : `/${path}`).split("?")[0];
  let body: Record<string, any> = {};
  if (typeof options.body === "string" && options.body.trim()) {
    try {
      body = JSON.parse(options.body);
    } catch {
      body = {};
    }
  }

  // ---- TEAMS ----
  if (normalized === "/teams" && method === "GET") {
    try {
      const snap = await getDocs(
        query(collection(firestore, "teams"), where("teamId", ">=", ""))
      );
      if (snap.empty) {
        return buildSeedStore().teams;
      }
      return snap.docs.map((d) => mapTeamDoc(d.data(), d.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "teams");
    }
  }

  const teamPatch = normalized.match(/^\/teams\/([^/]+)$/);
  if (teamPatch && method === "PATCH") {
    const teamId = sanitizeId(teamPatch[1], 64);
    const deps = Array.isArray(body.dependencies)
      ? body.dependencies.filter((x: unknown) => typeof x === "string").slice(0, 30)
      : [];
    try {
      await updateDoc(doc(firestore, "teams", teamId), {
        dependencies: deps,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "TEAM_DEPENDENCIES_UPDATED",
        "governance",
        teamId,
        `Updated dependency edges for ${teamId} (${deps.length} links)`
      );
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "teams", teamId));
      return mapTeamDoc(updated.data() || {}, teamId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
    }
  }

  // ---- DECISIONS ----
  if (normalized === "/decisions" && method === "GET") {
    let decSnap;
    try {
      decSnap = await getDocs(
        query(collection(firestore, "decisions"), where("decisionId", ">=", ""))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "decisions");
    }

    let nodeSnap;
    try {
      nodeSnap = await getDocs(
        query(collection(firestore, "ripple_nodes"), where("decisionId", ">=", ""))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "ripple_nodes");
    }

    if (decSnap.empty) {
      const baseline = buildSeedStore();
      return baseline.decisions.map((dec) => ({
        ...dec,
        nodes: baseline.nodes
          .filter((n) => n.decisionId === dec.decisionId)
          .map((n) => redactNodeForViewer(n, dec, viewer)),
      }));
    }
    const allNodes = nodeSnap.docs.map((d) => mapRippleNodeDoc(d.data(), d.id));
    const decisions = decSnap.docs
      .map((d) => mapDecisionDoc(d.data(), d.id))
      .map((dec) => ({
        ...dec,
        nodes: allNodes
          .filter((n) => n.decisionId === dec.decisionId)
          .map((n) => redactNodeForViewer(n, dec, viewer)),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return decisions;
  }

  if (normalized === "/decisions" && method === "POST") {
    const decisionId = sanitizeId(
      `dec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      128
    );
    const status: DecisionLifecycle =
      body.status === "approved" ||
      body.status === "pending_approval" ||
      body.status === "reversed"
        ? body.status
        : "draft";
    const isConfidential = Boolean(body.isConfidential);
    const classification =
      body.classification === "CONFIDENTIAL - EXEC/LEGAL ONLY" ||
      body.classification === "ORG-WIDE"
        ? body.classification
        : isConfidential
        ? "CONFIDENTIAL - EXEC/LEGAL ONLY"
        : "SCOPED TEAM";
    const ownerTeamId = sanitizeId(String(body.ownerTeamId || viewer.teamId), 64);
    const rawNodes: any[] = Array.isArray(body.nodes) ? body.nodes.slice(0, 20) : [];
    const blastScore = Math.max(
      0,
      Math.min(100, Math.round(Number(body.blastRadiusScore) || 72))
    );
    const nowIso = new Date().toISOString();

    const batch = writeBatch(firestore);
    const decPayload: Record<string, any> = {
      decisionId,
      title: clamp(body.title, 200, "Untitled Decision"),
      summary: clamp(body.summary, 2000, "Enterprise strategic change."),
      status,
      ownerId: sanitizeId(viewer.uid, 128),
      ownerTeamId,
      isConfidential,
      classification,
      blastRadiusScore: blastScore,
      blastRadiusLabel: clamp(
        body.blastRadiusLabel,
        80,
        blastScore >= 80
          ? "Critical Multi-Team Cascade"
          : blastScore >= 60
          ? "High Cross-Functional Impact"
          : "Moderate Operational Change"
      ),
      affectedHeadcount: Math.max(
        10,
        Math.round(Number(body.affectedHeadcount) || rawNodes.length * 18 + 20)
      ),
      financialExposure: clamp(body.financialExposure, 160, "$2.4M Enterprise Scope"),
      slaExposure: clamp(body.slaExposure, 160, "99.99% SLA Target"),
      approvedAt: status === "approved" ? nowIso : null,
      reversedAt: status === "reversed" ? nowIso : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (body.aiRecommendation) {
      decPayload.aiRecommendation = clamp(body.aiRecommendation, 1000);
    }

    batch.set(doc(firestore, "decisions", decisionId), decPayload);

    rawNodes.forEach((n, idx) => {
      const nodeId = sanitizeId(
        `node_${decisionId.slice(-8)}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
        128
      );
      const targetTeamId = sanitizeId(String(n.targetTeamId || "team_core_platform"), 64);
      const actionText = clamp(n.actionItem, 1000, "Complete team operational review");
      const tasks =
        Array.isArray(n.tasks) && n.tasks.length > 0
          ? n.tasks.slice(0, 15).map((t: any, ti: number) =>
              typeof t === "string"
                ? { id: `t_${ti + 1}`, label: clamp(t, 240), done: false }
                : {
                    id: String(t.id || `t_${ti + 1}`),
                    label: clamp(t.label, 240, "Complete step"),
                    done: Boolean(t.done),
                  }
            )
          : [{ id: "t_1", label: actionText.slice(0, 200), done: false }];

      batch.set(doc(firestore, "ripple_nodes", nodeId), {
        nodeId,
        decisionId,
        targetTeamId,
        orderHop: Number(n.orderHop) === 2 ? 2 : 1,
        consequence: clamp(n.consequence, 1200, "Downstream operational dependency impact."),
        redactedConsequence: clamp(
          n.redactedConsequence,
          600,
          "Scoped operational update required for this team."
        ),
        actionItem: actionText,
        tasks,
        ownerName: clamp(n.ownerName, 120, "Team Lead"),
        dueDate: clamp(
          n.dueDate,
          32,
          new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10)
        ),
        slaCountdown: `T-0${Math.min(9, 4 + idx)}d 00h`,
        acknowledged: false,
        blocked: false,
        visibility:
          n.visibility === "need_to_know" || isConfidential
            ? "need_to_know"
            : "org_wide",
        reversalStep: clamp(n.reversalStep, 1000, "Revert team configuration to baseline."),
        reversalPlaybook:
          Array.isArray(n.reversalPlaybook) && n.reversalPlaybook.length > 0
            ? n.reversalPlaybook.slice(0, 10).map((s: unknown) => clamp(s, 280))
            : ["Revert changes to pre-decision baseline", "Verify dependent SLAs"],
        status: status === "approved" ? "active" : status === "reversed" ? "reversed" : "pending",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    try {
      await batch.commit();
      await writeAuditLog(
        viewer,
        status === "approved" ? "DECISION_APPROVED" : "DECISION_CREATED",
        "approval",
        decisionId,
        `Published '${decPayload.title}' (${status}) impacting ${rawNodes.length} downstream teams`
      );
      await writeNotification({
        actor: viewer,
        category: "boss_added_decision",
        recipientScope: "users",
        targetTeamIds: Array.from(
          new Set([
            ownerTeamId,
            ...rawNodes.map((n) => sanitizeId(String(n.targetTeamId || "team_core_platform"), 64)),
          ])
        ),
        title: status === "approved" ? "Boss Added & Approved Decision" : "Boss Added New Decision",
        message: `${viewer.name} published '${decPayload.title}' impacting ${rawNodes.length} team(s).`,
        severity: status === "approved" ? "emerald" : "cyan",
        route: "/my-ripples",
        targetId: decisionId,
      }).catch(() => undefined);
      notifyStoreUpdated();
      return { decisionId, ...decPayload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `decisions/${decisionId}`);
    }
  }

  const decGet = normalized.match(/^\/decisions\/([^/]+)$/);
  if (decGet && method === "GET") {
    const decisionId = sanitizeId(decGet[1], 128);
    try {
      const [decSnap, nodesSnap] = await Promise.all([
        getDoc(doc(firestore, "decisions", decisionId)),
        getDocs(
          query(
            collection(firestore, "ripple_nodes"),
            where("decisionId", "==", decisionId)
          )
        ),
      ]);
      if (!decSnap.exists()) throw new Error("Decision not found");
      const dec = mapDecisionDoc(decSnap.data(), decisionId);
      const nodes = nodesSnap.docs.map((d) =>
        redactNodeForViewer(mapRippleNodeDoc(d.data(), d.id), dec, viewer)
      );
      return { ...dec, nodes };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `decisions/${decisionId}`);
    }
  }

  const decStatus = normalized.match(/^\/decisions\/([^/]+)\/status$/);
  if (decStatus && method === "POST") {
    const decisionId = sanitizeId(decStatus[1], 128);
    const nextStatus = body.status as DecisionLifecycle;
    const nowIso = new Date().toISOString();
    try {
      const batch = writeBatch(firestore);
      const patch: Record<string, any> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === "approved") patch.approvedAt = nowIso;
      if (nextStatus === "reversed") patch.reversedAt = nowIso;
      batch.update(doc(firestore, "decisions", decisionId), patch);

      const nodesSnap = await getDocs(
        query(
          collection(firestore, "ripple_nodes"),
          where("decisionId", "==", decisionId)
        )
      );
      const nextNodeStatus =
        nextStatus === "approved"
          ? "active"
          : nextStatus === "reversed"
          ? "reversed"
          : "pending";
      nodesSnap.docs.forEach((nDoc) => {
        const cur = nDoc.data();
        if (nextStatus === "reversed" || cur.status !== "completed") {
          batch.update(nDoc.ref, {
            status: nextNodeStatus,
            updatedAt: serverTimestamp(),
          });
        }
      });

      await batch.commit();
      await writeAuditLog(
        viewer,
        nextStatus === "reversed" ? "DECISION_REVERSED" : "DECISION_STATUS_UPDATED",
        nextStatus === "reversed" ? "reversal" : "approval",
        decisionId,
        `Changed decision ${decisionId} lifecycle status to ${nextStatus}`
      );
      if (nextStatus === "approved" || nextStatus === "reversed") {
        const decSnap = await getDoc(doc(firestore, "decisions", decisionId)).catch(() => null);
        const decTitle = decSnap?.exists() ? String(decSnap.data().title || decisionId) : decisionId;
        await writeNotification({
          actor: viewer,
          category: "boss_added_decision",
          recipientScope: "users",
          targetTeamIds: nodesSnap.docs.map((d) => String(d.data().targetTeamId || "")),
          title: nextStatus === "approved" ? "Boss Approved Decision" : "Boss Reversed Decision",
          message: `${viewer.name} ${nextStatus} '${decTitle}'.`,
          severity: nextStatus === "approved" ? "emerald" : "crimson",
          route: "/my-ripples",
          targetId: decisionId,
        }).catch(() => undefined);
      }
      notifyStoreUpdated();
      return handleFirestoreApiRequest(`/decisions/${decisionId}`, { method: "GET" }, viewer);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `decisions/${decisionId}`);
    }
  }

  // ---- RIPPLES ----
  if (normalized === "/my-ripples" && method === "GET") {
    let decSnap;
    try {
      decSnap = await getDocs(
        query(collection(firestore, "decisions"), where("decisionId", ">=", ""))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "decisions");
    }

    let nodeSnap;
    try {
      nodeSnap = await getDocs(
        query(collection(firestore, "ripple_nodes"), where("decisionId", ">=", ""))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "ripple_nodes");
    }

    if (nodeSnap.empty) {
      const baseline = buildSeedStore();
      const decMap = new Map(baseline.decisions.map((d) => [d.decisionId, d]));
      const all = baseline.nodes.map((n) =>
        redactNodeForViewer(n, decMap.get(n.decisionId), viewer)
      );
      if (viewer.role === "admin") return all;
      return all.filter(
        (n) =>
          n.targetTeamId === viewer.teamId ||
          n.visibility === "org_wide" ||
          decMap.get(n.decisionId)?.ownerTeamId === viewer.teamId
      );
    }
    const decMap = new Map(
      decSnap.docs.map((d) => [d.id, mapDecisionDoc(d.data(), d.id)])
    );
    const all = nodeSnap.docs.map((d) => {
      const n = mapRippleNodeDoc(d.data(), d.id);
      return redactNodeForViewer(n, decMap.get(n.decisionId), viewer);
    });
    if (viewer.role === "admin") return all;
    return all.filter(
      (n) =>
        n.targetTeamId === viewer.teamId ||
        n.visibility === "org_wide" ||
        decMap.get(n.decisionId)?.ownerTeamId === viewer.teamId
    );
  }

  const rippleAck = normalized.match(/^\/ripples\/([^/]+)\/acknowledge$/);
  if (rippleAck && method === "PATCH") {
    const nodeId = sanitizeId(rippleAck[1], 128);
    try {
      const snap = await getRippleNodeDocOrSeed(firestore, nodeId, viewer);
      const existing = mapRippleNodeDoc(snap.data() || {}, nodeId);
      await updateDoc(doc(firestore, "ripple_nodes", nodeId), {
        acknowledged: true,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "RIPPLE_ACKNOWLEDGED",
        "execution",
        nodeId,
        `${viewer.name} acknowledged ripple node ${nodeId}`
      );
      await writeNotification({
        actor: viewer,
        category: "user_accepted",
        recipientScope: "boss",
        targetTeamIds: [existing.targetTeamId],
        title: "User Accepted Ripple",
        message: `${viewer.name} accepted the ripple action for ${existing.targetTeamId}.`,
        severity: "emerald",
        route: "/operations",
        targetId: nodeId,
      }).catch(() => undefined);
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "ripple_nodes", nodeId));
      return mapRippleNodeDoc(updated.data() || {}, nodeId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ripple_nodes/${nodeId}`);
    }
  }

  const rippleComplete = normalized.match(/^\/ripples\/([^/]+)\/complete$/);
  if (rippleComplete && method === "PATCH") {
    const nodeId = sanitizeId(rippleComplete[1], 128);
    try {
      const snap = await getRippleNodeDocOrSeed(firestore, nodeId, viewer);
      const existing = mapRippleNodeDoc(snap.data() || {}, nodeId);
      const doneTasks = (existing.tasks || []).map((t) => ({ ...t, done: true }));
      await updateDoc(doc(firestore, "ripple_nodes", nodeId), {
        acknowledged: true,
        blocked: false,
        tasks: doneTasks,
        status: "completed",
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "RIPPLE_COMPLETED",
        "execution",
        nodeId,
        `${viewer.name} completed all checklist gates for ${existing.targetTeamId}`
      );
      await writeNotification({
        actor: viewer,
        category: "user_completed",
        recipientScope: "boss",
        targetTeamIds: [existing.targetTeamId],
        title: "User Completed Ripple",
        message: `${viewer.name} accepted & completed all ripple tasks for ${existing.targetTeamId}.`,
        severity: "emerald",
        route: "/operations",
        targetId: nodeId,
      }).catch(() => undefined);
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "ripple_nodes", nodeId));
      return mapRippleNodeDoc(updated.data() || {}, nodeId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ripple_nodes/${nodeId}`);
    }
  }

  const rippleTask = normalized.match(/^\/ripples\/([^/]+)\/tasks\/([^/]+)$/);
  if (rippleTask && method === "PATCH") {
    const nodeId = sanitizeId(rippleTask[1], 128);
    const taskId = rippleTask[2];
    try {
      const snap = await getRippleNodeDocOrSeed(firestore, nodeId, viewer);
      const existing = mapRippleNodeDoc(snap.data() || {}, nodeId);
      let toggledTaskLabel = taskId;
      let toggledNextState = false;
      const nextTasks = existing.tasks.map((t) => {
        if (t.id === taskId) {
          toggledTaskLabel = t.label;
          toggledNextState = !t.done;
          return { ...t, done: !t.done };
        }
        return t;
      });
      const allDone = nextTasks.length > 0 && nextTasks.every((t) => t.done);
      await updateDoc(doc(firestore, "ripple_nodes", nodeId), {
        acknowledged: true,
        tasks: nextTasks,
        status: allDone ? "completed" : existing.status === "completed" ? "active" : existing.status,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "RIPPLE_TASK_UPDATED",
        "execution",
        nodeId,
        `${viewer.name} ${toggledNextState ? "completed" : "reopened"} task '${toggledTaskLabel}' for ${existing.targetTeamId}`
      );
      if (allDone && existing.status !== "completed") {
        await writeNotification({
          actor: viewer,
          category: "user_completed",
          recipientScope: "boss",
          targetTeamIds: [existing.targetTeamId],
          title: "User Completed Ripple",
          message: `${viewer.name} completed all action items for ${existing.targetTeamId}.`,
          severity: "emerald",
          route: "/operations",
          targetId: nodeId,
        }).catch(() => undefined);
      }
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "ripple_nodes", nodeId));
      return mapRippleNodeDoc(updated.data() || {}, nodeId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ripple_nodes/${nodeId}`);
    }
  }

  const rippleUnblock = normalized.match(/^\/ripples\/([^/]+)\/unblock$/);
  if (rippleUnblock && method === "PATCH") {
    const nodeId = sanitizeId(rippleUnblock[1], 128);
    try {
      await getRippleNodeDocOrSeed(firestore, nodeId, viewer);
      await updateDoc(doc(firestore, "ripple_nodes", nodeId), {
        blocked: false,
        blockerReason: "",
        acknowledged: true,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "RIPPLE_BLOCKER_CLEARED",
        "execution",
        nodeId,
        `${viewer.name} (${viewer.role}) cleared dependency blocker on ${nodeId}`
      );
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "ripple_nodes", nodeId));
      return mapRippleNodeDoc(updated.data() || {}, nodeId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ripple_nodes/${nodeId}`);
    }
  }

  // ---- ADMIN & MANAGER: AUDIT LOGS ----
  if (normalized === "/admin/audit-logs" && method === "GET") {
    try {
      const snap = await getDocs(
        query(collection(firestore, "audit_logs"), where("logId", ">=", ""))
      );
      return snap.docs
        .map((d) => mapAuditDoc(d.data(), d.id))
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "audit_logs");
    }
  }

  // ---- ADMIN: SEED ----
  if (normalized === "/admin/seed" && method === "POST") {
    return seedFirestoreDatabase(viewer);
  }

  // ---- ADMIN: USERS (LIST, ADD, UPDATE, REMOVE) ----
  if (normalized === "/admin/users" && method === "GET") {
    try {
      const snap = await getDocs(collection(firestore, "users"));
      return snap.docs
        .map((d) => mapUserDoc(d.data(), d.id))
        .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "users");
    }
  }

  if (normalized === "/admin/users" && method === "POST") {
    const email = clamp(body.email, 254).toLowerCase();
    if (!email || !email.includes("@")) {
      throw new Error("A valid member email address is required.");
    }
    const name = clamp(body.name || email.split("@")[0], 120, "Workspace Member");
    const role: UserRole =
      body.role === "admin" || body.role === "manager" ? body.role : "member";
    const teamId = sanitizeId(String(body.teamId || "team_product_ops"), 64);
    const title = clamp(body.title, 120, "Team Specialist");
    const uid = sanitizeId(
      `usr_${email.replace(/[^a-z0-9]/g, "_").slice(0, 40)}_${Date.now().toString(36).slice(-4)}`,
      128
    );

    const batch = writeBatch(firestore);
    batch.set(doc(firestore, "users", uid), {
      uid,
      email,
      name,
      initials: deriveInitials(name),
      title,
      role,
      teamId,
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (role === "admin") {
      batch.set(doc(firestore, "admins", uid), {
        uid,
        email,
        grantedBy: sanitizeId(viewer.uid, 128),
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      await writeAuditLog(
        viewer,
        "MEMBER_ADDED",
        "governance",
        uid,
        `Added workspace member ${name} (${email}) as ${role} in ${teamId}`
      );
      await writeNotification({
        actor: viewer,
        category: "boss_added_user",
        recipientScope: "users",
        targetTeamIds: [teamId],
        title: "Boss Added New Member",
        message: `${viewer.name} added ${name} (${role}) to ${teamId}.`,
        severity: "cyan",
        route: "/command",
        targetId: uid,
      }).catch(() => undefined);
      notifyStoreUpdated();
      const saved = await getDoc(doc(firestore, "users", uid));
      return mapUserDoc(saved.data() || {}, uid);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }
  }

  const userRoute = normalized.match(/^\/admin\/users\/([^/]+)$/);
  if (userRoute && method === "PATCH") {
    const uid = sanitizeId(userRoute[1], 128);
    try {
      const existingSnap = await getDoc(doc(firestore, "users", uid));
      if (!existingSnap.exists()) throw new Error("Member not found.");
      const existing = mapUserDoc(existingSnap.data(), uid);
      const nextRole: UserRole = body.role || existing.role;
      const nextTeam = body.teamId ? sanitizeId(String(body.teamId), 64) : existing.teamId;
      const nextStatus = body.status || existing.status || "active";

      const existingAdminSnap =
        nextRole === "admin"
          ? await getDoc(doc(firestore, "admins", uid)).catch(() => null)
          : null;

      const batch = writeBatch(firestore);
      batch.update(doc(firestore, "users", uid), {
        role: nextRole,
        teamId: nextTeam,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (nextRole === "admin" && !existingAdminSnap?.exists()) {
        batch.set(doc(firestore, "admins", uid), {
          uid,
          email: existing.email,
          grantedBy: sanitizeId(viewer.uid, 128),
          createdAt: serverTimestamp(),
        });
      } else if (existing.role === "admin" && uid !== viewer.uid) {
        batch.delete(doc(firestore, "admins", uid));
      }

      await batch.commit();
      await writeAuditLog(
        viewer,
        "USER_RBAC_MODIFIED",
        "governance",
        uid,
        `Updated ${existing.name} (${existing.email}) -> role=${nextRole}, team=${nextTeam}, status=${nextStatus}`
      );
      await writeNotification({
        actor: viewer,
        category: "boss_updated_role",
        recipientScope: "user",
        recipientUid: uid,
        targetTeamIds: [nextTeam],
        title: "Boss Updated Your Access",
        message: `${viewer.name} updated your workspace role to ${nextRole} (${nextTeam}).`,
        severity: "amber",
        route: "/command",
        targetId: uid,
      }).catch(() => undefined);
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "users", uid));
      return mapUserDoc(updated.data() || {}, uid);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  }

  if (userRoute && method === "DELETE") {
    const uid = sanitizeId(userRoute[1], 128);
    if (uid === viewer.uid) {
      throw new Error("You cannot remove your own active admin account.");
    }
    try {
      const existingSnap = await getDoc(doc(firestore, "users", uid));
      const existing = existingSnap.exists() ? mapUserDoc(existingSnap.data(), uid) : null;
      const batch = writeBatch(firestore);
      batch.delete(doc(firestore, "users", uid));
      batch.delete(doc(firestore, "admins", uid));
      await batch.commit();
      await writeAuditLog(
        viewer,
        "MEMBER_REMOVED",
        "governance",
        uid,
        `Removed workspace member ${existing?.name || uid} (${existing?.email || "unknown"})`
      );
      notifyStoreUpdated();
      return { removed: true, uid };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
    }
  }

  // ---- ADMIN: ACCESS REQUESTS ----
  if (normalized === "/admin/requests" && method === "GET") {
    try {
      const snap = await getDocs(collection(firestore, "access_requests"));
      return snap.docs
        .map((d) => mapAccessRequestDoc(d.data(), d.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "access_requests");
    }
  }

  const reqRoute = normalized.match(/^\/admin\/requests\/([^/]+)$/);
  if (reqRoute && method === "PATCH") {
    const requestId = sanitizeId(reqRoute[1], 128);
    try {
      const snap = await getDoc(doc(firestore, "access_requests", requestId));
      if (!snap.exists()) throw new Error("Access request not found.");
      const reqItem = mapAccessRequestDoc(snap.data(), requestId);
      const nextStatus = body.status === "approved" ? "approved" : "rejected";
      const assignedRole: UserRole =
        body.role === "admin" || body.role === "manager" ? body.role : "member";
      const assignedTeamId = sanitizeId(
        String(body.teamId || reqItem.requestedTeamId || "team_product_ops"),
        64
      );
      const targetUid = sanitizeId(reqItem.requesterUid, 128);
      const existingUserSnap = await getDoc(doc(firestore, "users", targetUid));

      const batch = writeBatch(firestore);
      batch.update(doc(firestore, "access_requests", requestId), {
        status: nextStatus,
        reviewedBy: clamp(viewer.email, 254),
        updatedAt: serverTimestamp(),
      });

      if (nextStatus === "approved") {
        if (existingUserSnap.exists()) {
          batch.update(doc(firestore, "users", targetUid), {
            role: assignedRole,
            teamId: assignedTeamId,
            status: "active",
            title: "Approved Member",
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(firestore, "users", targetUid), {
            uid: targetUid,
            email: clamp(reqItem.email, 254),
            name: clamp(reqItem.name, 120),
            initials: deriveInitials(reqItem.name),
            title: "Approved Member",
            role: assignedRole,
            teamId: assignedTeamId,
            status: "active",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (assignedRole === "admin") {
          const existingAdminSnap = await getDoc(
            doc(firestore, "admins", targetUid)
          ).catch(() => null);
          if (!existingAdminSnap?.exists()) {
            batch.set(doc(firestore, "admins", targetUid), {
              uid: targetUid,
              email: clamp(reqItem.email, 254),
              grantedBy: sanitizeId(viewer.uid, 128),
              createdAt: serverTimestamp(),
            });
          }
        }
      } else if (
        existingUserSnap.exists() &&
        existingUserSnap.data().status === "pending"
      ) {
        batch.update(doc(firestore, "users", targetUid), {
          status: "disabled",
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      await writeAuditLog(
        viewer,
        nextStatus === "approved" ? "ACCESS_REQUEST_APPROVED" : "ACCESS_REQUEST_REJECTED",
        "governance",
        requestId,
        `${nextStatus === "approved" ? "Approved" : "Rejected"} access request for ${reqItem.name} (${reqItem.email}) as ${assignedRole}`
      );
      await writeNotification({
        actor: viewer,
        category: "boss_updated_role",
        recipientScope: "user",
        recipientUid: targetUid,
        targetTeamIds: [assignedTeamId],
        title:
          nextStatus === "approved"
            ? "Boss Approved Your Role"
            : "Access Request Reviewed",
        message:
          nextStatus === "approved"
            ? `${viewer.name} approved your ${assignedRole} role in ${assignedTeamId}.`
            : `${viewer.name} reviewed your role access request.`,
        severity: nextStatus === "approved" ? "emerald" : "amber",
        route: "/command",
        targetId: requestId,
      }).catch(() => undefined);
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "access_requests", requestId));
      return mapAccessRequestDoc(updated.data() || {}, requestId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `access_requests/${requestId}`);
    }
  }

  // ---- ADMIN: EXTERNAL API KEYS VAULT ----
  if (normalized === "/admin/integrations" && method === "GET") {
    try {
      const snap = await getDocs(collection(firestore, "admin_integrations"));
      return snap.docs
        .map((d) => mapIntegrationDoc(d.data(), d.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "admin_integrations");
    }
  }

  if (normalized === "/admin/integrations" && method === "POST") {
    const rawKey = String(body.rawKey || "").trim();
    if (rawKey.length < 6) {
      throw new Error("API key must be at least 6 characters.");
    }
    const label = clamp(body.label, 100);
    if (!label) throw new Error("API key label is required.");
    const provider = clamp(body.provider, 64, "Custom");
    const environment =
      body.environment === "staging" || body.environment === "sandbox"
        ? body.environment
        : "production";
    const keyId = sanitizeId(
      `key_${provider.toLowerCase().replace(/[^a-z0-9]/g, "_")}_${Date.now().toString(36)}`,
      128
    );
    const keyPreview = maskSecretKey(rawKey);
    const fingerprint = await sha256Short(rawKey);

    try {
      await setDoc(doc(firestore, "admin_integrations", keyId), {
        keyId,
        label,
        provider,
        environment,
        keyPreview,
        fingerprint,
        status: "active",
        createdBy: sanitizeId(viewer.uid, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "API_KEY_INSERTED",
        "governance",
        keyId,
        `Inserted ${provider} API key '${label}' (${keyPreview})`
      );
      notifyStoreUpdated();
      const saved = await getDoc(doc(firestore, "admin_integrations", keyId));
      return mapIntegrationDoc(saved.data() || {}, keyId);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admin_integrations/${keyId}`);
    }
  }

  const keyRoute = normalized.match(/^\/admin\/integrations\/([^/]+)$/);
  if (keyRoute && method === "PATCH") {
    const keyId = sanitizeId(keyRoute[1], 128);
    const nextStatus = body.status === "revoked" ? "revoked" : "active";
    try {
      await updateDoc(doc(firestore, "admin_integrations", keyId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        viewer,
        "API_KEY_STATUS_CHANGED",
        "governance",
        keyId,
        `Updated API key ${keyId} status to ${nextStatus}`
      );
      notifyStoreUpdated();
      const updated = await getDoc(doc(firestore, "admin_integrations", keyId));
      return mapIntegrationDoc(updated.data() || {}, keyId);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `admin_integrations/${keyId}`);
    }
  }

  if (keyRoute && method === "DELETE") {
    const keyId = sanitizeId(keyRoute[1], 128);
    try {
      await deleteDoc(doc(firestore, "admin_integrations", keyId));
      await writeAuditLog(
        viewer,
        "API_KEY_DELETED",
        "governance",
        keyId,
        `Deleted API key ${keyId} from admin vault`
      );
      notifyStoreUpdated();
      return { deleted: true, keyId };
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admin_integrations/${keyId}`);
    }
  }

  // ---- ADMIN: GEMINI API & MODEL SELECTION ----
  if (normalized === "/admin/ai-config" && method === "GET") {
    try {
      const snap = await getDoc(doc(firestore, "workspace_settings", "ai_config"));
      if (!snap.exists()) {
        return {
          settingId: "ai_config",
          ...DEFAULT_GEMINI_ENGINE_CONFIG,
          updatedBy: viewer.uid,
          updatedAt: new Date().toISOString(),
        };
      }
      const raw = snap.data();
      return {
        settingId: "ai_config",
        ...validateGeminiEngineConfig(raw),
        updatedBy: String(raw.updatedBy || viewer.uid),
        updatedAt: toIso(raw.updatedAt),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, "workspace_settings/ai_config");
    }
  }

  if (normalized === "/admin/ai-config" && (method === "PUT" || method === "POST")) {
    const validated = validateGeminiEngineConfig(body);
    try {
      await setDoc(doc(firestore, "workspace_settings", "ai_config"), {
        settingId: "ai_config",
        geminiModel: validated.geminiModel,
        geminiApiMode: validated.geminiApiMode,
        thinkingLevel: validated.thinkingLevel,
        updatedBy: sanitizeId(viewer.uid, 128),
        updatedAt: serverTimestamp(),
      });
      await fetch("/api/ai/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
      }).catch(() => undefined);
      await writeAuditLog(
        viewer,
        "GEMINI_API_CONFIG_UPDATED",
        "governance",
        "ai_config",
        `Updated Gemini engine to ${validated.geminiModel} (${validated.geminiApiMode}, thinking=${validated.thinkingLevel})`
      );
      notifyStoreUpdated();
      const saved = await getDoc(doc(firestore, "workspace_settings", "ai_config"));
      return {
        settingId: "ai_config",
        ...validated,
        updatedBy: viewer.uid,
        updatedAt: toIso(saved.data()?.updatedAt),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "workspace_settings/ai_config");
    }
  }

  // ---- ADMIN: FULL DATABASE EXPLORER ----
  if (normalized === "/admin/database" && method === "GET") {
    try {
      const [decSnap, nodeSnap, teamSnap, userSnap, reqSnap, logSnap, keySnap, settingsSnap, notifSnap] =
        await Promise.all([
          getDocs(collection(firestore, "decisions")),
          getDocs(collection(firestore, "ripple_nodes")),
          getDocs(collection(firestore, "teams")),
          getDocs(collection(firestore, "users")),
          getDocs(collection(firestore, "access_requests")),
          getDocs(collection(firestore, "audit_logs")),
          getDocs(collection(firestore, "admin_integrations")),
          getDocs(collection(firestore, "workspace_settings")),
          getDocs(collection(firestore, "notifications")),
        ]);
      return {
        source: "firestore_live",
        collections: {
          decisions: decSnap.docs.map((d) => mapDecisionDoc(d.data(), d.id)),
          ripple_nodes: nodeSnap.docs.map((d) => mapRippleNodeDoc(d.data(), d.id)),
          teams: teamSnap.docs.map((d) => mapTeamDoc(d.data(), d.id)),
          users: userSnap.docs.map((d) => mapUserDoc(d.data(), d.id)),
          access_requests: reqSnap.docs.map((d) => mapAccessRequestDoc(d.data(), d.id)),
          audit_logs: logSnap.docs
            .map((d) => mapAuditDoc(d.data(), d.id))
            .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
          admin_integrations: keySnap.docs.map((d) => mapIntegrationDoc(d.data(), d.id)),
          workspace_settings: settingsSnap.docs.map((d) => ({
            settingId: d.id,
            ...validateGeminiEngineConfig(d.data()),
            updatedBy: String(d.data().updatedBy || ""),
            updatedAt: toIso(d.data().updatedAt),
          })),
          notifications: notifSnap.docs
            .map((d) => mapNotificationDoc(d.data(), d.id))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        },
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "admin/database");
    }
  }

  throw new Error(`Unsupported Firestore endpoint: ${method} ${normalized}`);
}
