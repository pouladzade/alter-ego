import { Component } from 'react';
import type { ErrorInfo, JSX, ReactNode } from 'react';
import { problems } from '../core/problems';

interface Props {
  children: ReactNode;
}

/** Keeps a fault in one screen from emptying the whole page, and reports it. */
export class ProblemBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    problems.report(error, info.componentStack ?? undefined);
  }

  override render(): ReactNode {
    return this.state.failed ? (
      <Broken onRetry={() => this.setState({ failed: false })} />
    ) : (
      this.props.children
    );
  }
}

function Broken({ onRetry }: { onRetry: () => void }): JSX.Element {
  return (
    <main className="main">
      <div className="error-block" role="alert">
        <h3>This screen has a problem.</h3>
        <p>
          It is written down under Control, Problems. Your data and running work are not affected.
        </p>
      </div>
      <div className="toolbar">
        <button type="button" className="btn" onClick={onRetry}>
          Try again
        </button>
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      </div>
    </main>
  );
}
