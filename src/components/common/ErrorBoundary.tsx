import { Component, ErrorInfo, ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Uncaught error in component tree:", error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="p-5 max-w-lg mx-auto my-8 bg-white border border-slate-400 rounded text-center space-y-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {this.props.fallbackTitle || "Something went wrong loading this view"}
            </h3>
            <p className="text-xs text-slate-600 mt-1 max-w-sm mx-auto">
              {this.state.error?.message || "An unexpected error occurred while rendering this section."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
              }}
              className="px-4 py-1.5 border border-slate-400 bg-white text-foreground rounded text-xs font-bold hover:bg-slate-100 cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.reload();
              }}
              className="px-4 py-1.5 bg-slate-900 text-white rounded text-xs font-bold hover:bg-black cursor-pointer"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

