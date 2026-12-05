import { Component, type ReactNode } from 'react';

import { isStaleChunkError, reloadOnceForStaleChunks } from '../lib/staleChunks';

type Props = { children: ReactNode; fallbackMessage?: string };
type State = { hasError: boolean; error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // A page chunk from an older deploy is gone; reload once to get the current build.
    if (isStaleChunkError(error) && reloadOnceForStaleChunks()) return;
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-canvas px-4 font-body text-ink">
          <div className="max-w-md rounded-2xl border border-emerald-100 bg-white p-6 text-center shadow-panel">
            <h1 className="text-lg font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-600">
              {this.props.fallbackMessage || 'An unexpected error occurred. Please try refreshing the page.'}
            </p>
            {this.state.error && (
              <p className="mt-3 max-h-24 overflow-auto rounded bg-slate-50 p-2 text-left text-xs text-slate-500">
                {this.state.error.message}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              Refresh page
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
