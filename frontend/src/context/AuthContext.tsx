import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from "firebase/auth";
import {
  auth,
  googleProvider,
  isFirebaseConfigured,
} from "../lib/firebase";
import {
  bootstrapFirebaseUser,
  submitAccessRequestToFirestore,
  type OnboardingSelection,
} from "../lib/firestoreStore";
import {
  DEMO_ACCOUNTS,
  emitLiveToast,
  getDemoProfileFromStorage,
  type AccessRequestRecord,
  type DemoRole,
  type UserRole,
  type WorkspaceUser,
} from "../data/seedData";

const DEMO_STORAGE_KEY = "ripple_demo_profile";

interface AuthContextValue {
  user: { uid: string; email: string; photoURL?: string | null } | null;
  firebaseUser: FirebaseUser | null;
  profile: WorkspaceUser | null;
  pendingRequest: AccessRequestRecord | null;
  needsAccessRequest: boolean;
  isLiveFirebaseSession: boolean;
  isDemoSession: boolean;
  loading: boolean;
  isFirebaseConfigured: boolean;
  signInWithGoogle: (onboardingChoice?: OnboardingSelection) => Promise<void>;
  signInAsDemo: (role: DemoRole) => Promise<void>;
  submitAccessRequest: (input: {
    requestedTeamId: string;
    requestedRole: UserRole;
    note: string;
  }) => Promise<AccessRequestRecord>;
  refreshAuthStatus: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<{
    uid: string;
    email: string;
    photoURL?: string | null;
  } | null>(null);
  const [profile, setProfile] = useState<WorkspaceUser | null>(null);
  const [pendingRequest, setPendingRequest] =
    useState<AccessRequestRecord | null>(null);
  const [needsAccessRequest, setNeedsAccessRequest] = useState<boolean>(false);
  const [isDemoSession, setIsDemoSession] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);

  // Holds the role/team chosen on the Login screen right before signInWithPopup
  const pendingChoiceRef = useRef<OnboardingSelection | undefined>(undefined);
  // Prevents onAuthStateChanged from racing with signInWithGoogle on first login
  const signInInProgressRef = useRef<boolean>(false);
  const hydrationInFlightRef = useRef<{
    uid: string;
    promise: Promise<void>;
  } | null>(null);

  const hydrateFirebaseUser = useCallback(
    async (fbUser: FirebaseUser, explicitChoice?: OnboardingSelection) => {
      if (
        hydrationInFlightRef.current &&
        hydrationInFlightRef.current.uid === fbUser.uid &&
        !explicitChoice
      ) {
        return hydrationInFlightRef.current.promise;
      }

      const run = (async () => {
        setLoading(true);
        const choiceToUse = explicitChoice || pendingChoiceRef.current;
        pendingChoiceRef.current = undefined;
        try {
          try {
            sessionStorage.removeItem(DEMO_STORAGE_KEY);
          } catch {
            // ignore
          }
          const result = await bootstrapFirebaseUser(fbUser, choiceToUse);
          setFirebaseUser(fbUser);
          setProfile(result.profile);
          setPendingRequest(result.pendingRequest);
          setNeedsAccessRequest(result.needsAccessRequest);
          setIsDemoSession(false);
          if (result.profile && result.profile.status === "active") {
            setUser({
              uid: fbUser.uid,
              email: fbUser.email || "",
              photoURL: fbUser.photoURL,
            });
          } else {
            setUser(null);
          }
        } finally {
          setLoading(false);
          if (hydrationInFlightRef.current?.uid === fbUser.uid) {
            hydrationInFlightRef.current = null;
          }
        }
      })();

      hydrationInFlightRef.current = { uid: fbUser.uid, promise: run };
      return run;
    },
    []
  );

  const restoreDemoSessionIfPresent = useCallback(() => {
    const demoUser = getDemoProfileFromStorage();
    if (demoUser && demoUser.uid) {
      const normalized: WorkspaceUser = { ...demoUser, status: "active" };
      setFirebaseUser(null);
      setProfile(normalized);
      setPendingRequest(null);
      setNeedsAccessRequest(false);
      setIsDemoSession(true);
      setUser({
        uid: normalized.uid,
        email: normalized.email,
        photoURL: null,
      });
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      restoreDemoSessionIfPresent();
      setLoading(false);
      return undefined;
    }

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        // signInWithGoogle handles hydration directly with the user's selected role/team
        if (signInInProgressRef.current) {
          return;
        }
        try {
          await hydrateFirebaseUser(currentUser);
        } catch (err) {
          console.error("Failed to bootstrap Firebase user:", err);
          setLoading(false);
        }
      } else {
        if (!restoreDemoSessionIfPresent()) {
          setFirebaseUser(null);
          setUser(null);
          setProfile(null);
          setPendingRequest(null);
          setNeedsAccessRequest(false);
          setIsDemoSession(false);
        }
        setLoading(false);
      }
    });
    return unsub;
  }, [hydrateFirebaseUser, restoreDemoSessionIfPresent]);

  const signInWithGoogle = useCallback(
    async (onboardingChoice?: OnboardingSelection) => {
      if (!auth) {
        throw new Error("Firebase Authentication is not configured.");
      }
      signInInProgressRef.current = true;
      pendingChoiceRef.current = onboardingChoice;
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        await hydrateFirebaseUser(cred.user, onboardingChoice);
      } finally {
        signInInProgressRef.current = false;
      }
    },
    [hydrateFirebaseUser]
  );

  const signInAsDemo = useCallback(async (role: DemoRole) => {
    const safeRole: DemoRole = role === "manager" ? "manager" : "member";
    const demoAccount: WorkspaceUser = {
      ...DEMO_ACCOUNTS[safeRole],
      status: "active",
    };
    if (auth?.currentUser) {
      try {
        await signOut(auth);
      } catch {
        // ignore
      }
    }
    try {
      sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoAccount));
    } catch {
      // ignore
    }
    setFirebaseUser(null);
    setProfile(demoAccount);
    setPendingRequest(null);
    setNeedsAccessRequest(false);
    setIsDemoSession(true);
    setUser({
      uid: demoAccount.uid,
      email: demoAccount.email,
      photoURL: null,
    });
    setLoading(false);
    window.setTimeout(() => {
      emitLiveToast({
        teamName: `Demo ${demoAccount.role.toUpperCase()}`,
        teamColor: demoAccount.role === "manager" ? "#F59E0B" : "#06B6D4",
        message: `Signed in as ${demoAccount.name} (${demoAccount.title}).`,
        relativeTime: "just now",
        severity: demoAccount.role === "manager" ? "amber" : "cyan",
      });
    }, 120);
  }, []);

  const submitAccessRequest = useCallback(
    async (input: {
      requestedTeamId: string;
      requestedRole: UserRole;
      note: string;
    }) => {
      if (!auth?.currentUser) {
        throw new Error("Sign in with Google first to request a role upgrade.");
      }
      const created = await submitAccessRequestToFirestore(
        auth.currentUser,
        input
      );
      setPendingRequest(created);
      return created;
    },
    []
  );

  const refreshAuthStatus = useCallback(async () => {
    if (isDemoSession) {
      restoreDemoSessionIfPresent();
      return;
    }
    if (!auth?.currentUser) return;
    await hydrateFirebaseUser(auth.currentUser);
  }, [hydrateFirebaseUser, isDemoSession, restoreDemoSessionIfPresent]);

  const logout = useCallback(async () => {
    try {
      sessionStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // ignore
    }
    if (auth?.currentUser) {
      try {
        await signOut(auth);
      } catch {
        // ignore
      }
    }
    setFirebaseUser(null);
    setUser(null);
    setProfile(null);
    setPendingRequest(null);
    setNeedsAccessRequest(false);
    setIsDemoSession(false);
  }, []);

  const isLiveFirebaseSession = Boolean(
    isFirebaseConfigured && firebaseUser && user && !isDemoSession
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        profile,
        pendingRequest,
        needsAccessRequest,
        isLiveFirebaseSession,
        isDemoSession,
        loading,
        isFirebaseConfigured,
        signInWithGoogle,
        signInAsDemo,
        submitAccessRequest,
        refreshAuthStatus,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
