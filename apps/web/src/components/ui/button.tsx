import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

type Variant = 'default' | 'primary' | 'danger';
type Size = 'md' | 'sm';

/** Neutral on s0; the screen's main action on the accent; destructive on bad. */
const variants: Record<Variant, string> = {
  default: 'bg-s0 text-tx hover:bg-s1',
  primary: 'bg-ac text-bg hover:bg-[color-mix(in_srgb,var(--ac)_85%,var(--tx))]',
  danger: 'bg-bad text-bg hover:bg-[color-mix(in_srgb,var(--bad)_85%,var(--tx))]',
};

const sizes: Record<Size, string> = {
  md: 'h-9 px-3.5 text-[13px] touch:h-11 touch:px-4',
  sm: 'h-7 px-2.5 text-xs touch:h-11 touch:px-3.5',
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
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac',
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
