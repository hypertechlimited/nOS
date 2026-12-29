import React from 'react';
import { AlertTriangle, Maximize2, RotateCcw, X } from 'lucide-react';

interface Props {
  appName: string;
  windowId?: string;
  recoveryKey?: number;
  onErrorCaptured?: (windowId: string, message: string) => void;
  onRecover?: (windowId: string) => void;
  onResetBounds?: (windowId: string) => void;
  onCloseWindow?: (windowId: string) => void;
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.recoveryKey !== this.props.recoveryKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error) {
    console.error(`[nOS ErrorBoundary:${this.props.appName}]`, error);
    if (this.props.windowId && this.props.onErrorCaptured) {
      this.props.onErrorCaptured(this.props.windowId, error.message || 'Unexpected render error');
    }
  }

  handleReload = () => {
    this.setState({ error: null });
    if (this.props.windowId && this.props.onRecover) {
      this.props.onRecover(this.props.windowId);
    }
  };

  render() {
    if (this.state.error) {
      return (
        <div
          className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center"
          role="alert"
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-300">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="max-w-sm">
            <h3 className="text-base font-semibold">{this.props.appName} stopped unexpectedly</h3>
            <p className="mt-1 text-xs text-[var(--nos-muted)] font-mono-tabular">
              {this.state.error.message || 'Runtime exception isolated to this window.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={this.handleReload} className="nos-btn nos-btn-primary">
              <RotateCcw className="h-3.5 w-3.5" />
              Reload Window
            </button>
            {this.props.windowId && this.props.onResetBounds && (
              <button
                type="button"
                onClick={() => {
                  this.props.onResetBounds?.(this.props.windowId!);
                  this.handleReload();
                }}
                className="nos-btn"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Reset Bounds
              </button>
            )}
            {this.props.windowId && this.props.onCloseWindow && (
              <button
                type="button"
                onClick={() => this.props.onCloseWindow?.(this.props.windowId!)}
                className="nos-btn nos-btn-danger"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
