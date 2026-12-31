import { classInfo } from '../game/content';
import type { FeedClass } from '../game/types';
import { Icon } from './Icons';

export const CLASS_ICONS: Record<FeedClass, (p: { size?: number; style?: React.CSSProperties }) => React.ReactElement> = {
  STAPLE: (p) => <Icon.Heart {...p} />,
  SUITABLE: (p) => <Icon.Check {...p} />,
  LIMITED: (p) => <Icon.Little {...p} />,
  UNSAFE: (p) => <Icon.Stop {...p} />,
};

/** Colour + icon + 2-word label, so the meaning is clear even before a child can read. */
export function ClassBadge({ cls, size = 'md' }: { cls: FeedClass; size?: 'dot' | 'sm' | 'md' }) {
  const info = classInfo[cls];
  const I = CLASS_ICONS[cls];
  if (size === 'dot')
    return (
      <span className="grid size-9 place-items-center rounded-full text-white shadow-sm" style={{ background: info.color }} role="img" aria-label={info.kidLabel}>
        <I size={20} />
      </span>
    );
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-display font-extrabold whitespace-nowrap text-white ${size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-3 py-1 text-sm'}`}
      style={{ background: info.color }}
    >
      <I size={size === 'sm' ? 14 : 16} />
      {info.kidLabel}
    </span>
  );
}
