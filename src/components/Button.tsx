import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { audio, type Sfx } from '../audio/AudioEngine';

type Variant = 'primary' | 'secondary' | 'coral';

const colour: Record<Variant, string> = {
  primary: '',
  secondary: 'kbtn-navy',
  coral: 'kbtn-red',
};

interface BaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children?: ReactNode;
}

interface Props extends BaseProps {
  variant?: Variant;
  size?: 'md' | 'lg';
  icon?: ReactNode;
  sound?: Sfx | null;
}

export function Button({ variant = 'primary', size = 'lg', icon, sound = 'tap', className = '', children, onClick, ...rest }: Props) {
  return (
    <button
      type="button"
      className={`press kbtn ${colour[variant]} inline-flex items-center justify-center gap-2 font-black whitespace-nowrap ${size === 'lg' ? 'min-h-[4.25rem] px-7 text-2xl short:min-h-14 short:text-xl' : 'min-h-14 px-6 text-xl short:min-h-12 short:text-lg'} ${className}`}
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

export function IconButton({ label, children, className = '', onClick, ...rest }: BaseProps & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`press kicon grid size-13 shrink-0 place-items-center short:size-12 ${className}`}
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
