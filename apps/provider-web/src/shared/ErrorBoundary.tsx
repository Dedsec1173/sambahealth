import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  title?: string;
  hint?: string;
};

type State = {
  error: Error | null;
};

/**
 * Catches render crashes (e.g. a broken lazy route) so the shell does not
 * collapse into a blank white page with an empty #root.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Provider UI crash", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const title = this.props.title || "This screen failed to load";
    const hint =
      this.props.hint ||
      "Try refreshing. If it keeps failing, sign out and back in, or open Care panel.";
    return (
      <div className="errorBoundary" role="alert">
        <p className="kicker">Something went wrong</p>
        <h2 className="pageTitle">{title}</h2>
        <p className="muted">{hint}</p>
        <p className="chip chipAlert">{this.state.error.message}</p>
        <div className="rowGap">
          <button
            className="btn btnPrimary"
            type="button"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
          <a className="btn btnGhost" href="/provider/">
            Care panel
          </a>
        </div>
      </div>
    );
  }
}
