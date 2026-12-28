import { Component, type ReactNode } from 'react';

export function LoadingScreen({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="grid h-full place-items-center room" role="status">
      <div className="panel flex flex-col items-center gap-3 rounded-3xl px-8 py-5">
        <div className="flex gap-2">
          {['#6fdc7f', '#ffc53d', '#ff7a66'].map((c, i) => (
            <span key={c} className="animate-pulse size-5 rounded-full" style={{ background: c, animationDelay: `${i * 0.15}s` }} />
          ))}
        </div>
        <p className="font-display text-xl font-extrabold">{text}</p>
      </div>
    </div>
  );
}

/** Keeps a 3D or AR failure from crashing the whole game. */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback: (reset: () => void) => ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('Feed & Learn recovered from an error:', error);
  }
  render() {
    return this.state.failed ? this.props.fallback(() => this.setState({ failed: false })) : this.props.children;
  }
}
