import type { PackSummary } from '@sd/shared';
import { cn } from '../../../lib/cn';

const CHIP =
  'rounded-md border px-2.5 py-1 text-[12.5px] transition-colors duration-150 touch:min-h-11';

/** `all packs` first, then the packs (current first, marked `now`). `selected` null = all packs. */
export function PackChips({
  packs,
  selected,
  onSelect,
}: {
  packs: PackSummary[];
  selected: string | null;
  onSelect: (id: string | null) => void;
}) {
  const chip = (id: string | null, label: string) => (
    <button
      key={id ?? 'all'}
      type="button"
      aria-pressed={selected === id}
      onClick={() => onSelect(id)}
      className={cn(
        CHIP,
        selected === id
          ? 'border-ac bg-ac text-bg'
          : 'border-line text-sub hover:border-ac/60 hover:text-tx',
      )}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="packs" className="flex flex-wrap gap-1.5">
      {chip(null, 'all packs')}
      {packs.map((p) => chip(p.id, p.current ? `${p.id} · now` : p.id))}
    </div>
  );
}
