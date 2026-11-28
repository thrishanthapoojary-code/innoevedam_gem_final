import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import {
  emitLiveToast,
  formatDualTimestamp,
  type AdminIntegrationKeyRecord,
} from "../data/seedData";
import {
  DEFAULT_GEMINI_ENGINE_CONFIG,
  formatFirestoreErrorForUi,
  GEMINI_API_MODE_OPTIONS,
  GEMINI_MODEL_OPTIONS,
  THINKING_LEVEL_OPTIONS,
  type GeminiApiMode,
  type GeminiEngineConfig,
  type GeminiModelId,
  type GeminiThinkingLevel,
} from "../lib/workspaceRules";
import { useAuth } from "../context/AuthContext";

interface AiEngineStatus {
  configured: boolean;
  source: string;
  model: string;
  geminiModel?: GeminiModelId;
  geminiApiMode?: GeminiApiMode;
  thinkingLevel?: GeminiThinkingLevel;
  updated_at?: string;
}

const PROVIDERS = [
  "Gemini",
  "Slack",
  "Jira",
  "PagerDuty",
  "Linear",
  "GitHub",
  "Datadog",
  "Webhook",
  "Custom",
] as const;

function looksLikeGeminiApiKey(raw: string): boolean {
  return /^(AIza|AQ\.)/.test(raw.trim());
}

export default function AdminApiKeysPanel() {
  const { profile, firebaseUser } = useAuth();

  // Selectable Gemini-Specific API & Model Configuration
  const [aiStatus, setAiStatus] = useState<AiEngineStatus | null>(null);
  const [selectedModel, setSelectedModel] = useState<GeminiModelId>(
    DEFAULT_GEMINI_ENGINE_CONFIG.geminiModel
  );
  const [selectedApiMode, setSelectedApiMode] = useState<GeminiApiMode>(
    DEFAULT_GEMINI_ENGINE_CONFIG.geminiApiMode
  );
  const [selectedThinking, setSelectedThinking] = useState<GeminiThinkingLevel>(
    DEFAULT_GEMINI_ENGINE_CONFIG.thinkingLevel
  );
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [aiMessage, setAiMessage] = useState("");
  const [aiError, setAiError] = useState("");

  // External Required Integration API Keys Vault
  const [keys, setKeys] = useState<AdminIntegrationKeyRecord[]>([]);
  const [label, setLabel] = useState("");
  const [provider, setProvider] = useState<string>("Gemini");
  const [environment, setEnvironment] = useState<
    "production" | "staging" | "sandbox"
  >("production");
  const [rawKey, setRawKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyKeyId, setBusyKeyId] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [vaultBanner, setVaultBanner] = useState("");
  const [vaultError, setVaultError] = useState("");

  const loadAll = useCallback(async () => {
    try {
      const [statusRes, savedCfg, keysRes] = await Promise.all([
        apiRequest<AiEngineStatus>("/api/ai/status", {}, profile).catch(
          () => null
        ),
        apiRequest<GeminiEngineConfig>("/admin/ai-config", {}, profile).catch(
          () => null
        ),
        apiRequest<AdminIntegrationKeyRecord[]>(
          "/admin/integrations",
          {},
          profile
        ).catch(() => []),
      ]);
      if (statusRes) setAiStatus(statusRes);
      if (savedCfg) {
        setSelectedModel(savedCfg.geminiModel);
        setSelectedApiMode(savedCfg.geminiApiMode);
        setSelectedThinking(savedCfg.thinkingLevel);
      } else if (statusRes?.geminiModel) {
        setSelectedModel(statusRes.geminiModel);
        if (statusRes.geminiApiMode) setSelectedApiMode(statusRes.geminiApiMode);
        if (statusRes.thinkingLevel) setSelectedThinking(statusRes.thinkingLevel);
      }
      setKeys(Array.isArray(keysRes) ? keysRes : []);
    } catch (err: any) {
      setVaultError(err?.message || "Failed to load API key registry.");
    }
  }, [profile]);

  useEffect(() => {
    void loadAll();
    const sync = () => void loadAll();
    window.addEventListener("ripple-store-updated", sync);
    return () => window.removeEventListener("ripple-store-updated", sync);
  }, [loadAll]);

  const hasStoredGeminiPreviewOnly =
    Boolean(aiStatus && !aiStatus.configured) &&
    keys.some(
      (k) =>
        k.status === "active" &&
        (k.provider === "Gemini" || /^(AIza|AQ\.)/.test(k.keyPreview))
    );
  const isGeminiInput =
    provider === "Gemini" || looksLikeGeminiApiKey(rawKey);

  const activeModelMeta =
    GEMINI_MODEL_OPTIONS.find((m) => m.id === selectedModel) ||
    GEMINI_MODEL_OPTIONS[0];

  const handleSaveGeminiConfig = async () => {
    setSavingAiConfig(true);
    setAiMessage("");
    setAiError("");
    try {
      const saved = await apiRequest<GeminiEngineConfig>(
        "/admin/ai-config",
        {
          method: "PUT",
          body: JSON.stringify({
            geminiModel: selectedModel,
            geminiApiMode: selectedApiMode,
            thinkingLevel: selectedThinking,
          }),
        },
        profile
      );
      const msg = `Saved active Gemini API profile: ${saved.geminiModel} · ${saved.geminiApiMode} (Reasoning: ${saved.thinkingLevel}).`;
      setAiMessage(msg);
      emitLiveToast({
        teamName: "Gemini Engine",
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadAll();
    } catch (err: any) {
      const msg = formatFirestoreErrorForUi(
        err,
        "Failed to save Gemini API configuration."
      );
      setAiError(msg);
      emitLiveToast({
        teamName: "Gemini Engine",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setSavingAiConfig(false);
    }
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiMessage("");
    setAiError("");
    try {
      const res = await apiRequest<{
        status: string;
        model: string;
        latency_ms: number;
        message: string;
      }>(
        "/api/ai/test",
        {
          method: "POST",
          body: JSON.stringify({
            geminiModel: selectedModel,
            geminiApiMode: selectedApiMode,
            thinkingLevel: selectedThinking,
          }),
        },
        profile
      );
      const msg =
        res.status === "verified"
          ? `${res.message} · Verified on ${res.model} in ${res.latency_ms}ms.`
          : `${res.message} (${res.latency_ms}ms)`;
      setAiMessage(msg);
      emitLiveToast({
        teamName: "Gemini Engine",
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      await loadAll();
    } catch (err: any) {
      const msg =
        err?.message ||
        "Could not reach Gemini API. Paste a valid Gemini API key in the panel on the right and click Save API Key.";
      setAiError(msg);
      emitLiveToast({
        teamName: "Gemini Engine",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleInsertKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultBanner("");
    setVaultError("");
    const cleanedKey = rawKey.trim();
    if (cleanedKey.length < 6) {
      const msg = "API key value must be at least 6 characters.";
      setVaultError(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
      return;
    }
    const isGeminiKey = provider === "Gemini" || looksLikeGeminiApiKey(cleanedKey);
    const effectiveProvider = isGeminiKey ? "Gemini" : provider;
    const effectiveLabel =
      label.trim() ||
      (isGeminiKey
        ? cleanedKey.startsWith("AQ.")
          ? "Vertex Express Gemini Key"
          : "Gemini Live Key"
        : "");
    if (!effectiveLabel) {
      const msg = "Please provide a descriptive label for the API key.";
      setVaultError(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
      return;
    }

    setSubmitting(true);
    try {
      let geminiActivationMsg = "";
      if (isGeminiKey) {
        const idToken = await firebaseUser?.getIdToken();
        if (!idToken) {
          throw new Error("Sign in with an Admin Google account to activate a Gemini API key.");
        }
        const activation = await apiRequest<{
          status: string;
          model: string;
          latency_ms: number;
          keyPreview: string;
          message?: string;
        }>(
          "/api/admin/gemini-key",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              label: effectiveLabel,
              rawKey: cleanedKey,
            }),
          },
          profile
        );
        geminiActivationMsg =
          activation.message ||
          `Connected live Gemini API on ${activation.model} (${activation.latency_ms}ms).`;
      }

      const created = await apiRequest<AdminIntegrationKeyRecord>(
        "/admin/integrations",
        {
          method: "POST",
          body: JSON.stringify({
            label: effectiveLabel,
            provider: effectiveProvider,
            environment,
            rawKey: cleanedKey,
          }),
        },
        profile
      );
      setLabel("");
      setRawKey("");
      setShowKey(false);
      const msg = isGeminiKey
        ? `${geminiActivationMsg} Saved masked registry entry (${created.keyPreview}).`
        : `Saved ${created.provider} key "${created.label}" (${created.keyPreview}). Stored safely as masked preview + SHA-256 fingerprint.`;
      setVaultBanner(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#10B981",
        message: msg,
        relativeTime: "just now",
        severity: "emerald",
      });
      window.dispatchEvent(new Event("ripple-store-updated"));
      await loadAll();
    } catch (err: any) {
      const msg = err?.message || "Failed to save API key.";
      setVaultError(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleKeyStatus = async (item: AdminIntegrationKeyRecord) => {
    setBusyKeyId(item.keyId);
    setVaultError("");
    setVaultBanner("");
    const nextStatus = item.status === "active" ? "revoked" : "active";
    try {
      if (item.provider === "Gemini" && nextStatus === "revoked") {
        const idToken = await firebaseUser?.getIdToken();
        if (idToken) {
          await apiRequest(
            "/api/admin/gemini-key",
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${idToken}` },
            },
            profile
          ).catch(() => undefined);
        }
      }
      await apiRequest(
        `/admin/integrations/${item.keyId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
        profile
      );
      const msg =
        item.provider === "Gemini" && nextStatus === "active"
          ? `Key "${item.label}" marked active in registry. Paste your Gemini key above to activate it on the server.`
          : `Key "${item.label}" marked as ${nextStatus}.`;
      setVaultBanner(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: nextStatus === "active" ? "#10B981" : "#F59E0B",
        message: msg,
        relativeTime: "just now",
        severity: nextStatus === "active" ? "emerald" : "amber",
      });
      window.dispatchEvent(new Event("ripple-store-updated"));
      await loadAll();
    } catch (err: any) {
      const msg = err?.message || "Failed to update key status.";
      setVaultError(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyKeyId("");
    }
  };

  const handleDeleteKey = async (item: AdminIntegrationKeyRecord) => {
    setBusyKeyId(item.keyId);
    setVaultError("");
    setVaultBanner("");
    try {
      if (item.provider === "Gemini") {
        const idToken = await firebaseUser?.getIdToken();
        if (idToken) {
          await apiRequest(
            "/api/admin/gemini-key",
            {
              method: "DELETE",
              headers: { Authorization: `Bearer ${idToken}` },
            },
            profile
          ).catch(() => undefined);
        }
      }
      await apiRequest(
        `/admin/integrations/${item.keyId}`,
        { method: "DELETE" },
        profile
      );
      setConfirmDeleteId("");
      const msg = `Deleted API key "${item.label}" from vault.`;
      setVaultBanner(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#F59E0B",
        message: msg,
        relativeTime: "just now",
        severity: "amber",
      });
      window.dispatchEvent(new Event("ripple-store-updated"));
      await loadAll();
    } catch (err: any) {
      const msg = err?.message || "Failed to delete API key.";
      setVaultError(msg);
      emitLiveToast({
        teamName: "API Key Vault",
        teamColor: "#EF4444",
        message: msg,
        relativeTime: "just now",
        severity: "crimson",
      });
    } finally {
      setBusyKeyId("");
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Select Gemini Specific API & Model */}
      <section className="xl:col-span-5 liquid-glass rounded-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
              <Cpu className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-white">
                Gemini Specific API &amp; Model
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Select model, endpoint mode &amp; reasoning depth
              </p>
            </div>
          </div>

          <span
            className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
              aiStatus?.configured
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-amber-600 dark:text-amber-400"
            }`}
          >
            {aiStatus?.configured ? "GEMINI LIVE" : "PASTE KEY TO CONNECT"}
          </span>
        </div>

        {/* Select Gemini Model (Free-Tier Flash First) */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300">
              Select Gemini Model
            </label>
            <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
              Auto Flash failover on 429 quota
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {GEMINI_MODEL_OPTIONS.map((opt) => {
              const active = selectedModel === opt.id;
              const isFree = opt.billingTier === "free";
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedModel(opt.id)}
                  className={`rounded-xl p-3 text-left border transition-all ${
                    active
                      ? "bg-amber-500/15 border-amber-500/65 text-stone-900 dark:text-white shadow-sm"
                      : "app-subsurface border-transparent hover:border-stone-400/35 dark:hover:border-white/20 text-stone-700 dark:text-stone-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold truncate">
                      {opt.label}
                    </span>
                    {active ? (
                      <Check className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                    ) : (
                      <span
                        className={`font-mono text-[10px] font-semibold uppercase shrink-0 ${
                          isFree
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-amber-700 dark:text-amber-400"
                        }`}
                      >
                        {isFree ? "Free" : "Paid"}
                      </span>
                    )}
                  </div>
                  <p
                    className={`font-mono text-[10px] mt-0.5 ${
                      isFree
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-amber-700 dark:text-amber-400"
                    }`}
                  >
                    {opt.tier}
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1 leading-snug">
                    {opt.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Select Gemini Specific API Mode */}
        <div className="space-y-1.5">
          <label
            htmlFor="gemini-api-mode-select"
            className="block text-xs font-semibold text-stone-700 dark:text-stone-300"
          >
            Gemini API Endpoint Mode
          </label>
          <select
            id="gemini-api-mode-select"
            value={selectedApiMode}
            onChange={(e) => setSelectedApiMode(e.target.value as GeminiApiMode)}
            className="w-full rounded-xl app-input px-3.5 py-2.5 text-sm font-medium focus:border-amber-500 focus:outline-none"
          >
            {GEMINI_API_MODE_OPTIONS.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {mode.label} ({mode.endpointLabel})
              </option>
            ))}
          </select>
          <p className="text-[11px] text-stone-500 dark:text-stone-400">
            {
              GEMINI_API_MODE_OPTIONS.find((m) => m.id === selectedApiMode)
                ?.description
            }
          </p>
        </div>

        {/* Reasoning Depth */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-stone-700 dark:text-stone-300">
              Thinking Level
            </label>
            <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
              {activeModelMeta.supportsThinkingLevel
                ? "Supported on model"
                : "Auto-managed on Flash-Lite"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {THINKING_LEVEL_OPTIONS.map((lvl) => {
              const active = selectedThinking === lvl.id;
              return (
                <button
                  key={lvl.id}
                  type="button"
                  disabled={!activeModelMeta.supportsThinkingLevel}
                  onClick={() => setSelectedThinking(lvl.id)}
                  className={`rounded-xl px-3 py-2 text-center border transition-colors disabled:opacity-45 ${
                    active
                      ? "bg-amber-500/15 border-amber-500/60 text-stone-900 dark:text-white"
                      : "app-subsurface border-transparent text-stone-600 dark:text-stone-300"
                  }`}
                >
                  <span className="block font-mono text-xs font-bold">
                    {lvl.label}
                  </span>
                  <span className="block text-[10px] text-stone-500 dark:text-stone-400">
                    {lvl.detail}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl app-subsurface px-3.5 py-2.5 text-xs text-stone-600 dark:text-stone-400 flex items-start gap-2 leading-relaxed">
          <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
          <span>
            Gemini API keys added here connect directly on the server for live Decision Studio analysis and are never stored in plain text in the browser.
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleSaveGeminiConfig}
            disabled={savingAiConfig}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-stone-950 disabled:opacity-50 transition-colors"
          >
            <Save className="h-4 w-4" />
            <span>{savingAiConfig ? "Saving..." : "Apply Gemini API"}</span>
          </button>

          <button
            type="button"
            onClick={handleTestAi}
            disabled={testingAi}
            className="inline-flex items-center justify-center gap-2 rounded-xl app-subsurface hover:border-amber-500/45 px-4 py-2.5 text-xs font-bold text-stone-800 dark:text-stone-100 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${testingAi ? "animate-spin" : ""}`} />
            <span>{testingAi ? "Testing..." : "Test Selected API"}</span>
          </button>
        </div>

        {aiMessage && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>{aiMessage}</span>
          </div>
        )}

        {aiError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2 overflow-hidden">
            <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{aiError}</span>
          </div>
        )}
      </section>

      {/* Right: Required Integration API Keys Vault */}
      <section className="xl:col-span-7 liquid-glass rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center shrink-0">
              <KeyRound className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900 dark:text-white">
                Required Integration API Keys ({keys.length})
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Paste a Gemini API key to connect live AI directly, or store Slack, Jira, PagerDuty, Linear, GitHub &amp; webhook keys.
              </p>
            </div>
          </div>
        </div>

        {hasStoredGeminiPreviewOnly && (
          <div className="rounded-xl border border-amber-500/45 bg-amber-500/15 px-3.5 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5 leading-relaxed">
            <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <span>
              A masked Gemini key preview is in your registry, but the running server needs the full unmasked key to connect live AI. Paste your full{" "}
              <span className="font-mono font-semibold">AQ.</span> or{" "}
              <span className="font-mono font-semibold">AIza</span> key below and click{" "}
              <span className="font-semibold">Save &amp; Connect Gemini API</span>.
            </span>
          </div>
        )}

        <form
          onSubmit={handleInsertKey}
          className="rounded-xl app-subsurface p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1">
                Key Label
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g., Gemini Live Key or Slack Bot"
                className="w-full rounded-xl app-input px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1">
                Service Provider
              </label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full rounded-xl app-input px-3 py-2 text-sm font-medium focus:border-amber-500 focus:outline-none"
              >
                {PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1">
                Environment
              </label>
              <select
                value={environment}
                onChange={(e) =>
                  setEnvironment(
                    e.target.value as "production" | "staging" | "sandbox"
                  )
                }
                className="w-full rounded-xl app-input px-3 py-2 text-sm font-medium focus:border-amber-500 focus:outline-none"
              >
                <option value="production">Production</option>
                <option value="staging">Staging</option>
                <option value="sandbox">Sandbox</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-xs font-semibold text-stone-600 dark:text-stone-300 mb-1">
                Paste API Key / Secret Token
              </label>
              <div className="relative">
                <input
                  type={showKey ? "text" : "password"}
                  value={rawKey}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRawKey(val);
                    if (looksLikeGeminiApiKey(val)) {
                      setProvider("Gemini");
                    }
                  }}
                  placeholder="Paste AIza... or AQ.... Gemini API key or integration token..."
                  autoComplete="off"
                  className="w-full rounded-xl app-input pl-3 pr-10 py-2 text-sm font-mono focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  aria-label={showKey ? "Hide key" : "Show key"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-800 dark:hover:text-white"
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-stone-950 active:scale-95 disabled:opacity-50 transition-all shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>
                {submitting
                  ? isGeminiInput
                    ? "Connecting..."
                    : "Saving..."
                  : isGeminiInput
                  ? "Save & Connect Gemini API"
                  : "Save API Key"}
              </span>
            </button>
          </div>
        </form>

        {vaultBanner && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
            <span>{vaultBanner}</span>
          </div>
        )}

        {vaultError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2 overflow-hidden">
            <AlertCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{vaultError}</span>
          </div>
        )}

        <div className="divide-y divide-stone-900/[0.08] dark:divide-white/[0.08] max-h-[380px] overflow-y-auto pr-1">
          {keys.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 py-8 px-4 text-center text-xs text-stone-500 dark:text-stone-400">
              No integration keys registered yet. Paste Slack, Jira, PagerDuty, or webhook keys above.
            </div>
          ) : (
            keys.map((item) => {
              const dual = formatDualTimestamp(item.createdAt);
              const isBusy = busyKeyId === item.keyId;
              const isConfirming = confirmDeleteId === item.keyId;
              return (
                <div
                  key={item.keyId}
                  className="py-3.5 first:pt-1 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-sm font-bold text-stone-900 dark:text-white">
                        {item.label}
                      </span>
                      <span className="text-stone-400">·</span>
                      <span className="font-semibold text-amber-700 dark:text-amber-400">
                        {item.provider}
                      </span>
                      <span className="text-stone-400">·</span>
                      <span className="font-mono uppercase text-stone-500 dark:text-stone-400">
                        {item.environment}
                      </span>
                      <span className="text-stone-400">·</span>
                      <span
                        className={`font-mono font-semibold uppercase ${
                          item.status === "active"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-stone-500 dark:text-stone-400">
                      <span>{item.keyPreview}</span>
                      <span className="truncate max-w-[200px]">
                        {item.fingerprint}
                      </span>
                      <span>{dual.utc}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleKeyStatus(item)}
                      className="rounded-lg app-input px-3 py-1.5 text-xs font-semibold hover:border-amber-500/50 disabled:opacity-50"
                    >
                      {item.status === "active" ? "Revoke" : "Activate"}
                    </button>

                    {isConfirming ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteKey(item)}
                          className="rounded-lg bg-rose-500 hover:bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId("")}
                          className="rounded-lg app-input px-2 py-1.5 text-xs font-semibold"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(item.keyId)}
                        aria-label={`Delete ${item.label}`}
                        className="rounded-lg p-2 text-stone-500 hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
