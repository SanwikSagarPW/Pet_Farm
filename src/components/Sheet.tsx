import type { ReactNode } from 'react';
import { IconButton } from './Button';
import { BottomPanel } from './Fit';
import { Icon } from './Icons';

/** Bottom sheet on phones, centred card on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div data-ui className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-night/60 roomy:justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <BottomPanel className="roomy:rounded-[2rem]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between land:mb-2">
          <h2 className="text-2xl font-black">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <Icon.Close />
          </IconButton>
        </div>
        {children}
      </BottomPanel>
    </div>
  );
}
