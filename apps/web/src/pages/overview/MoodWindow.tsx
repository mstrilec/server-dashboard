import { useMemo } from 'react';
import { PixelSprite } from '../../components/glass/PixelSprite';
import { Window } from '../../components/glass/Window';
import {
  moodTimeline,
  useMetricsHistory,
  useMood,
  vitals,
  warmthTone,
  type Tone,
} from '../../lib/mood';
import { useSmart } from '../../lib/smart';
import { useSystemInfo } from '../../lib/system';
import { safeTimeZone, useNow } from '../../lib/time';
import { useChannel } from '../../lib/ws';
import type { MetricsPoint, MetricsSnapshot } from '@sd/shared';
import { MoodStrip } from './MoodStrip';
import { Pulse } from './Pulse';

const TONE_BG: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad' };
const NONE: MetricsPoint[] = [];
const WARMTH_MAX_C = 90;

function Vital({
  id,
  value,
  percent,
  tone,
}: {
  id: string;
  /** Display text, or null for `—`. */
  value: string | null;
  percent: number | null;
  tone: string;
}) {
  return (
    <div data-vital={id} className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-mut">{id}</span>
        <span className="font-mono text-sub">{value ?? '—'}</span>
      </div>
      <div className="mt-1 h-[6px] overflow-hidden rounded-[3px] bg-s0">
        <div className={`h-full rounded-[3px] ${tone}`} style={{ width: `${percent ?? 0}%` }} />
      </div>
    </div>
  );
}

export function MoodWindow({ index, className }: { index?: number; className?: string }) {
  const { mood, caption, cpuAvg30s } = useMood();
  const snapshot = useChannel<MetricsSnapshot>('metrics');
  const smart = useSmart().data;
  const history = useMetricsHistory().data;
  const tz = safeTimeZone(useSystemInfo().data?.timezone);
  const now = useNow(60_000);
  const v = vitals(snapshot, smart);
  const points = Array.isArray(history) ? history : NONE;
  const timeline = useMemo(() => moodTimeline(points, tz, now), [points, tz, now]);

  return (
    <Window index={index} className={className}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <div className="mood-sway">
            <PixelSprite mood={mood} scale={5} label={caption} />
          </div>
          <p className="min-w-0 text-[13px] text-tx">Mood: {caption}</p>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Vital
            id="energy"
            value={v.energy === null ? null : `${v.energy}%`}
            percent={v.energy}
            tone="bg-ok"
          />
          <Vital
            id="fullness"
            value={v.fullness === null ? null : `${v.fullness}%`}
            percent={v.fullness}
            tone="bg-ac"
          />
          <Vital
            id="health"
            value={v.health.value === null ? null : `${v.health.value}%`}
            percent={v.health.value}
            tone={v.health.bad ? 'bg-bad' : 'bg-ok'}
          />
          <Vital
            id="warmth"
            value={v.warmthC === null ? null : `${Math.round(v.warmthC)}°C`}
            percent={
              v.warmthC === null
                ? null
                : Math.min(100, Math.max(0, (v.warmthC / WARMTH_MAX_C) * 100))
            }
            tone={v.warmthC === null ? 'bg-s1' : TONE_BG[warmthTone(v.warmthC)]}
          />
        </div>
        <Pulse cpuAvg30s={cpuAvg30s} />
        <div>
          <p className="mb-1 font-mono text-[11px] text-mut">mood · 24 h</p>
          <MoodStrip timeline={timeline} tz={tz} />
        </div>
      </div>
    </Window>
  );
}
