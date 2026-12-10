import { useEffect, useState, type CSSProperties } from 'react';
import { moodCaption, type Mood } from '../../lib/mood';
import { SPRITE_BLINK, SPRITE_PALETTE, SPRITES } from './sprites';

const BLINK_EVERY_MS = 4000;
const BLINK_FOR_MS = 150;

const ANIMATION: Record<Mood, string> = {
  calm: 'bob 2.4s ease-in-out infinite',
  sweat: 'shake 0.3s linear infinite',
  sleep: 'none',
};

/** Eyes shut for a moment every few seconds while calm; off with reduced motion. */
function useBlink(active: boolean): boolean {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (!active || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let off: ReturnType<typeof setTimeout> | undefined;
    const every = setInterval(() => {
      setClosed(true);
      off = setTimeout(() => setClosed(false), BLINK_FOR_MS);
    }, BLINK_EVERY_MS);
    return () => {
      clearInterval(every);
      clearTimeout(off);
      setClosed(false);
    };
  }, [active]);
  return closed;
}

export function PixelSprite({
  mood,
  scale = 4,
  label,
}: {
  mood: Mood;
  scale?: number;
  /** Accessible name; defaults to the mood's plain caption. */
  label?: string;
}) {
  const blinking = useBlink(mood === 'calm');
  const rows = mood === 'calm' && blinking ? SPRITE_BLINK : SPRITES[mood];
  const size = 16 * scale;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div style={{ animation: ANIMATION[mood] }}>
        <svg
          role="img"
          aria-label={label ?? moodCaption(mood, 0, null)}
          width={size}
          height={size}
          viewBox="0 0 16 16"
          shapeRendering="crispEdges"
          style={{ display: 'block' }}
        >
          {rows.flatMap((row, y) =>
            [...row].map((ch, x) =>
              ch === '.' ? null : (
                <rect
                  key={`${x}-${y}`}
                  x={x}
                  y={y}
                  width={1}
                  height={1}
                  fill={SPRITE_PALETTE[ch]}
                />
              ),
            ),
          )}
        </svg>
      </div>
      {mood === 'sleep' &&
        (['z', 'z', 'Z'] as const).map((z, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="absolute font-mono font-bold text-sub"
            style={
              {
                left: size * (0.7 + i * 0.07),
                top: size * (0.1 - i * 0.07),
                fontSize: Math.max(8, size * 0.18),
                opacity: 0,
                animation: `zzz 3s ease-in-out ${i}s infinite`,
              } satisfies CSSProperties
            }
          >
            {z}
          </span>
        ))}
    </div>
  );
}
