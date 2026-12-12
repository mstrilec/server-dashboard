import { X } from 'lucide-react';
import { formatDayShort } from '../../lib/time';

/** «день: 10 гру ✕» in a window header; a click shows every day again. */
export function DayChip({ day, onClear }: { day: string; onClear: () => void }) {
  const label = `день: ${formatDayShort(day)}`;
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={`${label}, показати всі дні`}
      className="inline-flex h-6 items-center gap-1 rounded-full bg-s0 px-2.5 text-[12px] text-tx transition-colors duration-150 hover:bg-s1 touch:h-9"
    >
      {label}
      <X aria-hidden className="size-3 text-mut" />
    </button>
  );
}
