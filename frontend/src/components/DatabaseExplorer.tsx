import { useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Database,
  Download,
  RefreshCw,
  Search,
  Table2,
  X,
} from "lucide-react";
import { emitLiveToast, formatDualTimestamp } from "../data/seedData";

export type DatabaseCollectionKey =
  | "decisions"
  | "ripple_nodes"
  | "teams"
  | "users"
  | "access_requests"
  | "audit_logs"
  | "admin_integrations"
  | "workspace_settings";

export interface DatabaseSnapshot {
  source: "firestore_live" | "demo_local";
  collections: Record<DatabaseCollectionKey, Record<string, any>[]>;
}

const COLLECTION_META: {
  key: DatabaseCollectionKey;
  label: string;
  description: string;
  columns: { key: string; label: string; kind?: "id" | "badge" | "date" | "mono" | "text" }[];
}[] = [
  {
    key: "decisions",
    label: "decisions",
    description: "Strategic decisions, blast scores, AI verdicts & lifecycle timestamps",
    columns: [
      { key: "decisionId", label: "ID", kind: "id" },
      { key: "title", label: "Title", kind: "text" },
      { key: "status", label: "Status", kind: "badge" },
      { key: "ownerTeamId", label: "Owner Team", kind: "mono" },
      { key: "blastRadiusScore", label: "Blast", kind: "mono" },
      { key: "classification", label: "Classification", kind: "badge" },
      { key: "createdAt", label: "Created (UTC / IST)", kind: "date" },
    ],
  },
  {
    key: "ripple_nodes",
    label: "ripple_nodes",
    description: "Downstream 1st-order & 2nd-order team impact tasks and undo playbooks",
    columns: [
      { key: "nodeId", label: "Node ID", kind: "id" },
      { key: "decisionId", label: "Decision", kind: "mono" },
      { key: "targetTeamId", label: "Target Team", kind: "mono" },
      { key: "orderHop", label: "Hop", kind: "badge" },
      { key: "status", label: "Status", kind: "badge" },
      { key: "ownerName", label: "Owner", kind: "text" },
      { key: "dueDate", label: "Due", kind: "mono" },
    ],
  },
  {
    key: "users",
    label: "users",
    description: "Workspace members, RBAC roles, team assignments & activation status",
    columns: [
      { key: "uid", label: "UID", kind: "id" },
      { key: "name", label: "Name", kind: "text" },
      { key: "email", label: "Email", kind: "mono" },
      { key: "role", label: "Role", kind: "badge" },
      { key: "teamId", label: "Team", kind: "mono" },
      { key: "status", label: "Status", kind: "badge" },
    ],
  },
  {
    key: "access_requests",
    label: "access_requests",
    description: "First-time Firebase sign-in onboarding requests awaiting admin review",
    columns: [
      { key: "requestId", label: "Request ID", kind: "id" },
      { key: "name", label: "Applicant", kind: "text" },
      { key: "email", label: "Email", kind: "mono" },
      { key: "requestedRole", label: "Requested Role", kind: "badge" },
      { key: "requestedTeamId", label: "Team", kind: "mono" },
      { key: "status", label: "Status", kind: "badge" },
      { key: "createdAt", label: "Submitted (UTC / IST)", kind: "date" },
    ],
  },
  {
    key: "teams",
    label: "teams",
    description: "Organization topology nodes, leads, SLAs & dependency edges",
    columns: [
      { key: "teamId", label: "Team ID", kind: "id" },
      { key: "name", label: "Team Name", kind: "text" },
      { key: "lead", label: "Lead", kind: "text" },
      { key: "headcount", label: "Headcount", kind: "mono" },
      { key: "sla", label: "SLA", kind: "text" },
      { key: "dependencies", label: "Dependencies", kind: "mono" },
    ],
  },
  {
    key: "audit_logs",
    label: "audit_logs",
    description: "Immutable governance, approval, reversal & admin mutation logs",
    columns: [
      { key: "logId", label: "Log ID", kind: "id" },
      { key: "action", label: "Action", kind: "badge" },
      { key: "category", label: "Category", kind: "badge" },
      { key: "actorEmail", label: "Actor", kind: "mono" },
      { key: "summary", label: "Summary", kind: "text" },
      { key: "timestamp", label: "Timestamp (UTC / IST)", kind: "date" },
    ],
  },
  {
    key: "admin_integrations",
    label: "admin_integrations",
    description: "Masked integration API key vault entries & SHA-256 fingerprints",
    columns: [
      { key: "keyId", label: "Key ID", kind: "id" },
      { key: "label", label: "Label", kind: "text" },
      { key: "provider", label: "Provider", kind: "badge" },
      { key: "environment", label: "Env", kind: "badge" },
      { key: "keyPreview", label: "Masked Preview", kind: "mono" },
      { key: "status", label: "Status", kind: "badge" },
      { key: "createdAt", label: "Created (UTC / IST)", kind: "date" },
    ],
  },
  {
    key: "workspace_settings",
    label: "workspace_settings",
    description: "Admin-selected Gemini AI model, API mode, and reasoning configuration",
    columns: [
      { key: "settingId", label: "Setting ID", kind: "id" },
      { key: "geminiModel", label: "Gemini Model", kind: "mono" },
      { key: "geminiApiMode", label: "API Mode", kind: "badge" },
      { key: "thinkingLevel", label: "Reasoning", kind: "badge" },
      { key: "updatedAt", label: "Updated (UTC / IST)", kind: "date" },
    ],
  },
];

function badgeStyle(value: string): string {
  const v = value.toLowerCase();
  if (
    v === "approved" ||
    v === "active" ||
    v === "completed" ||
    v === "admin" ||
    v === "production"
  ) {
    return "bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300";
  }
  if (
    v === "reversed" ||
    v === "rejected" ||
    v === "revoked" ||
    v === "disabled" ||
    v === "reversal"
  ) {
    return "bg-rose-500/15 border-rose-500/35 text-rose-700 dark:text-rose-300";
  }
  if (
    v === "pending" ||
    v === "pending_approval" ||
    v === "manager" ||
    v === "staging" ||
    v.includes("confidential")
  ) {
    return "bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300";
  }
  return "bg-cyan-500/15 border-cyan-500/30 text-cyan-800 dark:text-cyan-300";
}

interface Props {
  snapshot: DatabaseSnapshot | null;
  loading: boolean;
  onRefresh: () => void;
}

export default function DatabaseExplorer({ snapshot, loading, onRefresh }: Props) {
  const [selectedCollection, setSelectedCollection] =
    useState<DatabaseCollectionKey>("decisions");
  const [viewMode, setViewMode] = useState<"table" | "json">("table");
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState(false);
  const [inspectedRow, setInspectedRow] = useState<Record<string, any> | null>(null);

  const activeMeta = useMemo(
    () =>
      COLLECTION_META.find((c) => c.key === selectedCollection) ||
      COLLECTION_META[0],
    [selectedCollection]
  );

  const rows = useMemo(() => {
    const raw = snapshot?.collections?.[selectedCollection] || [];
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((item) => JSON.stringify(item).toLowerCase().includes(q));
  }, [snapshot, selectedCollection, search]);

  const totalDocs = useMemo(() => {
    if (!snapshot?.collections) return 0;
    return Object.values(snapshot.collections).reduce(
      (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
      0
    );
  }, [snapshot]);

  const handleCopyJson = async () => {
    const payload = JSON.stringify(rows, null, 2);
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      emitLiveToast({
        teamName: "Database Explorer",
        teamColor: "#10B981",
        message: `Copied ${rows.length} ${selectedCollection} JSON documents to clipboard.`,
        relativeTime: "just now",
        severity: "emerald",
      });
    } catch {
      setCopied(false);
      emitLiveToast({
        teamName: "Database Explorer",
        teamColor: "#EF4444",
        message: "Clipboard permission denied while copying JSON.",
        relativeTime: "just now",
        severity: "crimson",
      });
    }
  };

  const handleDownloadJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        source: snapshot?.source || "demo_local",
        collection: selectedCollection,
        count: rows.length,
        documents: rows,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ripple-${selectedCollection}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    emitLiveToast({
      teamName: "Database Explorer",
      teamColor: "#06B6D4",
      message: `Exported ${rows.length} documents from "${selectedCollection}".`,
      relativeTime: "just now",
      severity: "cyan",
    });
  };

  const renderCell = (
    row: Record<string, any>,
    col: { key: string; kind?: string }
  ) => {
    const raw = row[col.key];
    if (raw === undefined || raw === null || raw === "") {
      return <span className="text-slate-400 dark:text-slate-600">—</span>;
    }

    if (col.kind === "date") {
      const dual = formatDualTimestamp(String(raw));
      return (
        <div className="font-mono text-[11px] whitespace-nowrap">
          <p className="text-slate-700 dark:text-slate-300">{dual.utc}</p>
          <p className="text-cyan-700 dark:text-cyan-400">{dual.ist}</p>
        </div>
      );
    }

    if (col.kind === "badge") {
      const label =
        col.key === "orderHop" ? `Hop ${raw}` : String(raw).replace(/_/g, " ");
      return (
        <span
          className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase whitespace-nowrap ${badgeStyle(
            String(raw)
          )}`}
        >
          {label}
        </span>
      );
    }

    if (Array.isArray(raw)) {
      return (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
          {raw.length === 0 ? "[]" : raw.join(", ")}
        </span>
      );
    }

    if (col.kind === "id") {
      return (
        <span className="font-mono text-xs text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
          {String(raw)}
        </span>
      );
    }

    if (col.kind === "mono") {
      return (
        <span className="font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
          {String(raw)}
        </span>
      );
    }

    const str = String(raw);
    return (
      <span className="block text-xs text-slate-800 dark:text-slate-200 line-clamp-2 min-w-[160px] max-w-[260px]">
        {str}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Collection Switcher */}
      <div className="liquid-glass rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
              <Database className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Database Explorer ({totalDocs} total records)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Source:{" "}
                <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">
                  {snapshot?.source === "firestore_live"
                    ? "Firebase Cloud Firestore (Live)"
                    : "Demo Local Preview Store"}
                </span>{" "}
                · Click any row to inspect the formatted document JSON
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onRefresh();
                emitLiveToast({
                  teamName: "Database Explorer",
                  teamColor: "#06B6D4",
                  message: "Refreshing Cloud Firestore collections...",
                  relativeTime: "just now",
                  severity: "cyan",
                });
              }}
              disabled={loading}
              className="rounded-xl app-subsurface px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-cyan-500/40 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="rounded-xl app-subsurface px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-cyan-500/40 inline-flex items-center gap-1.5"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? "Copied" : "Copy JSON"}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="rounded-xl bg-cyan-500 hover:bg-cyan-400 px-3 py-2 text-xs font-bold text-white dark:text-slate-950 inline-flex items-center gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Collection</span>
            </button>
          </div>
        </div>

        {/* Collection selector bar */}
        <div className="flex flex-wrap gap-2">
          {COLLECTION_META.map((col) => {
            const count = snapshot?.collections?.[col.key]?.length || 0;
            const active = selectedCollection === col.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => {
                  setSelectedCollection(col.key);
                  setInspectedRow(null);
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold border transition-all inline-flex items-center gap-2 ${
                  active
                    ? "bg-cyan-500 border-cyan-500 text-white dark:text-slate-950"
                    : "app-subsurface text-slate-700 dark:text-slate-300 hover:border-cyan-500/40"
                }`}
              >
                <span className="font-mono">{col.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] font-mono ${
                    active
                      ? "bg-black/15 text-white dark:text-slate-950"
                      : "bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter & view toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200 dark:border-white/10">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Filter ${activeMeta.label} records...`}
              className="w-full rounded-xl app-input pl-9 pr-3 py-2 text-xs focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
              {activeMeta.description}
            </span>
            <div className="inline-flex rounded-xl app-subsurface p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 ${
                  viewMode === "table"
                    ? "bg-cyan-500 text-white dark:text-slate-950"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>Table</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("json")}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 ${
                  viewMode === "json"
                    ? "bg-cyan-500 text-white dark:text-slate-950"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Formatted JSON</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Data Output */}
      <div className="liquid-glass rounded-2xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No documents found in <span className="font-mono">{activeMeta.label}</span>
            {search ? ` matching "${search}".` : "."}
          </div>
        ) : viewMode === "json" ? (
          <pre className="p-5 text-xs font-mono text-slate-800 dark:text-cyan-100 bg-slate-50 dark:bg-[#060911] overflow-x-auto max-h-[520px] overflow-y-auto leading-relaxed">
            {JSON.stringify(rows, null, 2)}
          </pre>
        ) : (
          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-100/95 dark:bg-[#0b111e]/95 backdrop-blur border-b border-slate-200 dark:border-white/10 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  {activeMeta.columns.map((col) => (
                    <th key={col.key} className="px-4 py-3 whitespace-nowrap">
                      {col.label}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06] align-top">
                {rows.map((row, idx) => (
                  <tr
                    key={
                      row.decisionId ||
                      row.nodeId ||
                      row.uid ||
                      row.requestId ||
                      row.teamId ||
                      row.logId ||
                      row.keyId ||
                      idx
                    }
                    onClick={() => setInspectedRow(row)}
                    className="hover:bg-cyan-500/[0.06] cursor-pointer transition-colors"
                  >
                    {activeMeta.columns.map((col) => (
                      <td key={col.key} className="px-4 py-3">
                        {renderCell(row, col)}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setInspectedRow(row);
                        }}
                        className="rounded-lg app-subsurface px-2.5 py-1 text-[11px] font-bold text-cyan-700 dark:text-cyan-300 hover:border-cyan-500/40"
                      >
                        JSON
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Row Formatted JSON Inspector */}
      {inspectedRow && (
        <div className="liquid-glass rounded-2xl p-5 space-y-3 border border-cyan-500/35">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-cyan-500" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Document Inspector ·{" "}
                <span className="font-mono text-cyan-600 dark:text-cyan-400">
                  {activeMeta.label}
                </span>
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setInspectedRow(null)}
              className="rounded-lg p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <pre className="rounded-xl p-4 text-xs font-mono text-slate-800 dark:text-cyan-100 bg-slate-50 dark:bg-[#060911] border border-slate-200 dark:border-white/10 overflow-x-auto max-h-[320px] overflow-y-auto leading-relaxed">
            {JSON.stringify(inspectedRow, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}
