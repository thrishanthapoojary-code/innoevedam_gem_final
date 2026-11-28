import { auth, isFirebaseConfigured } from "./firebase";
import { handleFirestoreApiRequest } from "./firestoreStore";
import {
  getDemoProfileFromStorage,
  handleDemoApiRequest,
  type TeamRecord,
  type WorkspaceUser,
} from "../data/seedData";

function parseBodyJson(rawBody: BodyInit | null | undefined): Record<string, any> {
  if (typeof rawBody === "string" && rawBody.trim()) {
    try {
      return JSON.parse(rawBody);
    } catch {
      return {};
    }
  }
  return {};
}

async function fetchServerJson<T = any>(
  url: string,
  options: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...((options.headers as Record<string, string>) || {}),
    },
  });

  const contentType = response.headers.get("content-type") || "";
  const rawText = await response.text();

  if (contentType.includes("text/html") || rawText.trim().startsWith("<!")) {
    throw new Error(
      `Expected JSON from ${url} but received text/html (HTTP ${response.status}). Ensure the server is handling /api routes.`
    );
  }

  let payload: Record<string, any> | null = null;
  if (rawText.trim()) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      throw new Error(
        `Received invalid JSON from ${url} (HTTP ${response.status}).`
      );
    }
  }

  if (!response.ok) {
    throw new Error(
      payload?.error ||
        payload?.detail ||
        `Server request to ${url} failed (HTTP ${response.status}).`
    );
  }

  if (!payload || typeof payload !== "object") {
    throw new Error(`Server request to ${url} returned an empty response.`);
  }

  return payload as T;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {},
  viewerOverride?: WorkspaceUser | null
): Promise<T> {
  const normalizedPath = (path.startsWith("/") ? path : `/${path}`).split("?")[0];
  const method = (options.method || "GET").toUpperCase();

  // 1. Server-side Gemini AI status, config, test & health endpoints (/api/*)
  if (normalizedPath.startsWith("/api/")) {
    return await fetchServerJson<T>(normalizedPath, options);
  }

  // 2. Server-side Gemini Decision Impact Analysis (/decisions/analyze -> /api/decisions/analyze)
  if (normalizedPath === "/decisions/analyze" && method === "POST") {
    const bodyObj = parseBodyJson(options.body);
    let teams: TeamRecord[] = Array.isArray(bodyObj.teams) ? bodyObj.teams : [];
    if (teams.length === 0) {
      try {
        teams = await apiRequest<TeamRecord[]>("/teams", {}, viewerOverride);
      } catch {
        teams = [];
      }
    }

    const requestPayload: Record<string, unknown> = { ...bodyObj, teams };
    return await fetchServerJson<T>("/api/decisions/analyze", {
      method: "POST",
      body: JSON.stringify(requestPayload),
    });
  }

  // 3. Authenticated Firebase Cloud session -> live Firestore database
  if (isFirebaseConfigured && auth?.currentUser) {
    const fallbackViewer: WorkspaceUser = viewerOverride || {
      uid: auth.currentUser.uid,
      email: auth.currentUser.email || "",
      name: auth.currentUser.displayName || "Workspace Member",
      initials: (auth.currentUser.displayName || auth.currentUser.email || "WM")
        .slice(0, 2)
        .toUpperCase(),
      title: "Workspace Member",
      role: "member",
      teamId: "team_product_ops",
      status: "active",
    };

    return (await handleFirestoreApiRequest(
      path,
      options,
      fallbackViewer
    )) as T;
  }

  // 4. Demo account session (Demo Member, Demo Manager, Demo Admin)
  const demoProfile = getDemoProfileFromStorage();
  if (demoProfile) {
    return (await handleDemoApiRequest(
      path,
      options,
      viewerOverride || demoProfile
    )) as T;
  }

  throw new Error(
    "Please sign in with Google or pick a Demo account to access workspace data."
  );
}
