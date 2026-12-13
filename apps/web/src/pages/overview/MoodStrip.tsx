import type { Mood } from '../../lib/mood';
import { formatClock } from '../../lib/time';

const COLOR: Record<Mood, string> = { sleep: 'var(--s1)', calm: 'var(--ac)', sweat: 'var(--bad)' };
const WORD: Record<Mood, string> = { sleep: 'sleeping', calm: 'calm', sweat: 'sweating' };

/** One cell per half hour of the last 24 h, coloured by mood; grey where nothing was recorded. */
export function MoodStrip({
  timeline,
  tz,
}: {
  timeline: { start: number; mood: Mood | null }[];
  tz: string;
}) {
  return (
    <ul aria-label="mood · 24 h" className="m-0 flex list-none gap-[2px] p-0">
      {timeline.map((b) => (
        <li
          key={b.start}
          title={`${formatClock(b.start, tz)} · ${b.mood ? WORD[b.mood] : 'no data'}`}
          className="h-[10px] min-w-0 flex-1 rounded-[2px]"
          style={{ background: b.mood ? COLOR[b.mood] : 'var(--s0)' }}
        />
      ))}
    </ul>
  );
}
