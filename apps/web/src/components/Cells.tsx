import { cn } from '../lib/cn';

export interface CellsProps {
  /** Share 0..1; null when the reading is unavailable. */
  value: number | null;
  count?: 14 | 20;
  label?: string;
  className?: string;
}

/** Load meter made of square cells instead of a smooth bar. */
export function Cells({ value, count = 14, label, className }: CellsProps) {
  const known = value !== null && Number.isFinite(value);
  const share = known ? Math.min(1, Math.max(0, value)) : 0;
  const filled = Math.round(share * count);
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={known ? Math.round(share * 100) : undefined}
      aria-valuetext={known ? undefined : 'немає даних'}
      className={cn('grid gap-[2px]', className)}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          data-cell=""
          data-filled={i < filled}
          className={cn('aspect-square rounded-[1px]', i < filled ? 'bg-lamp' : 'bg-control')}
        />
      ))}
    </div>
  );
}
