import { cn } from '../lib/cn';

export type StatusTone = 'ok' | 'off' | 'bad';

const tones: Record<StatusTone, string> = {
  ok: 'bg-moss',
  off: 'border-[1.5px] border-mute',
  bad: 'bg-red',
};

/** Small square state marker. Decorative unless given a label. */
export function StatusSquare({
  tone,
  label,
  className,
}: {
  tone: StatusTone;
  label?: string;
  className?: string;
}) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-tone={tone}
      className={cn('inline-block size-2 shrink-0', tones[tone], className)}
    />
  );
}
