import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { audio, type Sfx } from '../audio/AudioEngine';

type Variant = 'primary' | 'secondary' | 'coral' | 'sky' | 'sun' | 'ghost';

// Kenney UI Pack colours (see index.css).
const colour: Record<Variant, string> = {
  primary: 'green',
  secondary: 'grey',
  coral: 'red',
  sky: 'blue',
  sun: 'yellow',
  ghost: 'grey',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'md' | 'lg';
  icon?: ReactNode;
  sound?: Sfx | null;
}

export function Button({ variant = 'primary', size = 'lg', icon, sound = 'tap', className = '', children, onClick, ...rest }: Props) {
  return (
    <button
      type="button"
      className={`press kbtn kbtn-${colour[variant]} inline-flex items-center justify-center gap-2 font-black ${size === 'lg' ? 'min-h-[4.5rem] px-7 text-2xl' : 'min-h-14 px-6 text-xl'} ${className}`}
      onClick={(e) => {
        if (sound) audio.play(sound);
        onClick?.(e);
      }}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className = '', variant = 'secondary', onClick, ...rest }: Props & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`press kround kround-${colour[variant]} grid size-16 shrink-0 place-items-center pb-1 ${className}`}
      onClick={(e) => {
        audio.play('tap');
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </button>
  );
}
