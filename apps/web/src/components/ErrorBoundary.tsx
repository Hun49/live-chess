import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || "Unexpected application error." };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error boundary prevents blank white screens; avoid logging PII or stack traces in prod.
  }

  override render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
          <div className="card w-full p-6">
            <h1 className="text-lg font-bold text-ink">Something went wrong</h1>
            <p className="mt-2 text-xs text-muted">{this.state.message}</p>
            <button
              type="button"
              className="btn-primary mt-4 px-4 py-2 text-xs"
              onClick={() => window.location.reload()}
            >
              Reload Live Chess
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
