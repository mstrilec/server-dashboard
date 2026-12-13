import type { PackAward } from '@sd/shared';
import { Window } from '../../../components/glass/Window';
import { awardTitle, awardValue } from '../../../lib/packs';

/** The six awards. With `onPlayer` a winner's name opens that player's card. */
export function Awards({
  awards,
  title = '~/awards',
  onPlayer,
  index,
  className,
}: {
  awards: PackAward[];
  title?: string;
  onPlayer?: (uuid: string) => void;
  index?: number;
  className?: string;
}) {
  return (
    <Window title={title} index={index} className={className}>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {awards.map((a) => (
          <li key={a.kind} className="min-w-0 rounded-md bg-bg2 px-2.5 py-2 text-[13px]">
            <span className="block text-[11px] text-mut">{awardTitle(a.kind)}</span>
            {a.winner ? (
              <>
                {onPlayer ? (
                  <button
                    type="button"
                    onClick={() => onPlayer(a.winner!.uuid)}
                    className="block max-w-full truncate text-left font-semibold transition-colors duration-150 hover:text-ac touch:min-h-11"
                  >
                    {a.winner.name}
                  </button>
                ) : (
                  <span className="block truncate font-semibold">{a.winner.name}</span>
                )}
                <span className="text-[12px] text-sub tabular-nums">· {awardValue(a)}</span>
              </>
            ) : (
              <span className="text-mut">—</span>
            )}
          </li>
        ))}
      </ul>
    </Window>
  );
}
