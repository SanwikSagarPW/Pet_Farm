import { Component, type ReactNode } from 'react';

export function LoadingScreen({ text = 'Loading…' }: { text?: string }) {
  return (
    <div className="grid h-full place-items-center sky-bg" role="status">
      <div className="flex flex-col items-center gap-4">
        <div className="flex gap-2">
          {['#83B98A', '#F5CB69', '#F18C7B'].map((c, i) => (
            <span key={c} className="bob size-5 rounded-full" style={{ background: c, animationDelay: `${i * 0.15}s` }} />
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
