import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-9 w-full min-w-0 rounded-sm border border-line bg-console px-3 text-text',
        'tabular-nums placeholder:text-console-dim touch:h-11',
        'transition-colors duration-150 hover:border-wire',
        'aria-invalid:border-red disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
