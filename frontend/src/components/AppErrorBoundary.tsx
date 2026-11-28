import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class AppErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    let readable = error?.message || "Unexpected application error.";
    try {
      const parsed = JSON.parse(readable);
      if (parsed?.error && parsed?.operationType) {
        readable = `Firestore ${parsed.operationType} on ${parsed.path || "database"}: ${parsed.error}`;
      }
    } catch {
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("AppErrorBoundary caught:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-screen flex items-center justify-center obsidian-canvas-bg p-6">
          <div className="max-w-lg w-full liquid-glass rounded-3xl p-8 space-y-5 text-center">
            <div className="mx-auto h-14 w-14 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center">
              <AlertTriangle className="h-7 w-7 text-rose-500" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                Workspace Interrupted
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 break-words font-mono bg-slate-100 dark:bg-white/5 rounded-xl p-3">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 px-5 py-2.5 text-sm font-bold text-white dark:text-slate-950 transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Reload Application</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
