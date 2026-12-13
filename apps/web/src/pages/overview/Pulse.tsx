import type { CSSProperties } from 'react';
import { pulseBpm } from '../../lib/mood';

/** An ECG line drawn once per heartbeat; the beat length (60 / bpm s) goes through a CSS variable. */
export function Pulse({ cpuAvg30s }: { cpuAvg30s: number | null }) {
  const bpm = pulseBpm(cpuAvg30s ?? 0);
  return (
    <div className="flex items-center gap-3">
      <svg
        role="img"
        aria-label="pulse"
        viewBox="0 0 120 24"
        preserveAspectRatio="none"
        className="h-6 min-w-0 flex-1 text-ac"
      >
        <polyline
          className="pulse-line"
          style={{ '--pulse-dur': `${(60 / bpm).toFixed(3)}s` } as CSSProperties}
          pathLength={100}
          points="0,12 30,12 36,12 40,4 45,21 50,12 62,12 68,9 74,12 120,12"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="shrink-0 font-mono text-[12px] text-mut">{bpm} bpm</span>
    </div>
  );
}
