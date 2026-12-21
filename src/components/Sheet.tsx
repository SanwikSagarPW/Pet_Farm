import type { ReactNode } from 'react';
import { Icon } from './Icons';
import { audio } from '../audio/AudioEngine';

/** Bottom sheet on phones, centred card on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div data-ui className="fixed inset-0 z-50 flex items-end justify-center bg-bark/35 sm:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-in max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-[2rem] bg-cream p-5 shadow-soft safe-bottom sm:rounded-[2rem]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-2xl font-black">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            className="press grid size-11 place-items-center rounded-full bg-white"
            onClick={() => {
              audio.play('tap');
              onClose();
            }}
          >
            <Icon.Close />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
