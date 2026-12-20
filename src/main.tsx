import { StrictMode, Component, ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __deferredInstallPrompt?: Event | null;
  }
}

if (typeof window !== 'undefined') {
  if (import.meta.env.DEV) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    window.__deferredInstallPrompt = event;
  });

  window.addEventListener('appinstalled', () => {
    window.__deferredInstallPrompt = null;
  });

  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().catch(() => {});
  }
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

// Filter out third-party Chrome extension errors that don't belong to the application
if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    const msg = event.message || '';
    const filename = event.filename || '';
    if (
      filename.startsWith('chrome-extension://') ||
      msg.includes('chrome: call method') ||
      msg.includes('Extension context') ||
      msg.includes('Window message') ||
      msg.includes('timed out')
    ) {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason?.message || String(event.reason || '');
    const stack = event.reason?.stack || '';
    if (
      reason.includes('chrome: call method') ||
      reason.includes('Extension context') ||
      reason.includes('timed out') ||
      reason.includes('Window message') ||
      stack.includes('chrome-extension://')
    ) {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
  });
}

class RootErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    // If error is from an external chrome extension, ignore it
    if (
      error.message?.includes('chrome: call method') ||
      error.stack?.includes('chrome-extension://')
    ) {
      return { hasError: false, error: null };
    }
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Root uncaught application error:", error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleReset = () => {
    try {
      localStorage.clear();
      window.location.reload();
    } catch {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-slate-900 text-white font-sans">
          <div className="max-w-md w-full bg-slate-800 border border-slate-600 rounded p-6 text-center space-y-4">
            <h2 className="text-xl font-black text-white">Something went wrong</h2>
            <div className="bg-slate-900 p-4 rounded text-left overflow-auto max-h-60 border border-slate-700">
              <p className="text-xs text-rose-300 font-mono break-words leading-relaxed">
                {this.state.error?.toString()}
              </p>
              {this.state.error?.stack && (
                <pre className="text-[10px] text-slate-400 mt-2 font-mono whitespace-pre-wrap overflow-x-auto">
                  {this.state.error.stack}
                </pre>
              )}
            </div>
            <div className="flex gap-2 justify-center pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="px-4 py-2 bg-primary text-white rounded text-xs font-bold hover:brightness-110 cursor-pointer"
              >
                Reload Page
              </button>
              <button
                type="button"
                onClick={this.handleReset}
                className="px-4 py-2 bg-slate-700 text-slate-200 rounded text-xs font-bold hover:bg-slate-600 cursor-pointer"
              >
                Reset Local Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
);

