import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-line bg-bg2 px-3 text-tx',
        'tabular-nums placeholder:text-mut touch:h-11',
        'transition-colors duration-150 hover:border-mut',
        'aria-invalid:border-bad disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
