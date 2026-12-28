import type { ReactNode } from 'react';
import { Icon } from './Icons';

/** Gold tick on the corner of the chosen tile. */
export function SelectedBadge() {
  return (
    <span aria-hidden className="absolute -right-2 -bottom-2 z-10 grid size-6.5 place-items-center rounded-full border-2 border-gold-light bg-[#f59a1b] text-white shadow-pop">
      <Icon.Check size={18} />
    </span>
  );
}

/** Small counter at the top of the screen, e.g. the stars. */
export function Counter({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="panel flex h-10 items-center gap-2 rounded-full pr-4 pl-1.5 font-display text-lg font-black">
      {icon}
      {children}
    </div>
  );
}

export function Meter({ part, color, label, className = 'h-3.5' }: { part: number; color: string; label: string; className?: string }) {
  const percent = Math.round(part * 100);
  return (
    <div className={`meter ${className}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: `${percent}%`, background: color }} />
    </div>
  );
}
