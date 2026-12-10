import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

type Variant = 'default' | 'primary' | 'danger' | 'ghost';
type Size = 'md' | 'sm';

const variants: Record<Variant, string> = {
  default: 'bg-control text-text hover:bg-control-hover',
  primary: 'bg-lamp text-on-lamp hover:bg-lamp-hover',
  danger: 'border-[1.5px] border-red text-red-text hover:bg-red/15',
  ghost: 'text-mute hover:text-text hover:bg-control/60',
};

const sizes: Record<Size, string> = {
  md: 'h-9 px-3.5 text-[13px] rounded-md touch:h-11 touch:px-4',
  sm: 'h-7 px-2.5 text-xs rounded-sm touch:h-11 touch:px-3.5',
};

export type ButtonProps = ComponentProps<'button'> & { variant?: Variant; size?: Size };

export function Button({
  variant = 'default',
  size = 'md',
  type = 'button',
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 font-semibold whitespace-nowrap',
        'transition-colors duration-150 select-none',
        'disabled:pointer-events-none disabled:opacity-45',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}
