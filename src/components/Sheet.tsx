import type { ReactNode } from 'react';
import { IconButton } from './Button';
import { Icon } from './Icons';

/** Bottom sheet on phones, centred card on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div data-ui data-over-3d className="fixed inset-0 z-50 flex items-end justify-center bg-bark/35 sm:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-in max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[2.5rem] bg-cream p-5 shadow-soft safe-bottom sm:rounded-[2.5rem]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-2xl font-black">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <Icon.Close />
          </IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}
