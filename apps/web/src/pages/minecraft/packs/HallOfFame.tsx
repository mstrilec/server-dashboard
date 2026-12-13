import type { HallOfFameEntry, PackSummary } from '@sd/shared';
import { Window } from '../../../components/glass/Window';
import { formatHours } from '../../../lib/packs';

/** Hours per pack per player, biggest total first. The table scrolls inside its window. */
export function HallOfFame({
  packs,
  entries,
  index,
  className,
}: {
  packs: PackSummary[];
  entries: HallOfFameEntry[];
  index?: number;
  className?: string;
}) {
  const columns = [...packs].sort(
    (a, b) =>
      (a.period?.start ?? Infinity) - (b.period?.start ?? Infinity) ||
      a.id.localeCompare(b.id, 'en', { sensitivity: 'base' }),
  );
  const rows = [...entries].sort(
    (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  );
  return (
    <Window title="~/hall of fame · hours per pack" index={index} className={className}>
      {rows.length === 0 ? (
        <p className="text-[13px] text-mut">nobody yet</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="hall of fame" className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="text-mut">
                <th scope="col" className="py-1 pr-3 text-left font-normal">
                  player
                </th>
                {columns.map((p) => (
                  <th key={p.id} scope="col" className="px-2 py-1 text-right font-normal">
                    {p.id}
                  </th>
                ))}
                <th scope="col" className="py-1 pl-2 text-right font-normal">
                  total
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="py-1 pr-3 text-left font-semibold whitespace-nowrap">{r.name}</td>
                  {columns.map((p) => {
                    const h = Object.hasOwn(r.hours, p.id) ? r.hours[p.id] : undefined;
                    return (
                      <td
                        key={p.id}
                        className={`px-2 py-1 text-right tabular-nums whitespace-nowrap ${h === undefined ? 'text-line' : ''}`}
                      >
                        {h === undefined ? '—' : formatHours(h)}
                      </td>
                    );
                  })}
                  <td className="py-1 pl-2 text-right text-sub tabular-nums whitespace-nowrap">
                    {formatHours(r.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Window>
  );
}
