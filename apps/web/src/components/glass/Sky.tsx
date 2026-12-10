import type { WorldPhase, WorldState } from '@sd/shared';
import { useEffect, useMemo, useState } from 'react';

const DROPS = 14;
const DAY_TICKS = 12000;

const SKY: Record<WorldPhase, string> = {
  day: 'linear-gradient(var(--bg2), color-mix(in srgb, var(--info) 38%, var(--bg2)))',
  sunset: 'linear-gradient(var(--bg2), color-mix(in srgb, var(--warn) 34%, var(--bg2)))',
  night: 'linear-gradient(var(--bg), var(--s0))',
  sunrise: 'linear-gradient(var(--bg2), color-mix(in srgb, var(--c2) 30%, var(--bg2)))',
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** 0 = left horizon, 0.5 = zenith, 1 = right horizon. */
function arcPosition(world: WorldState, moon: boolean): number {
  const t = world.daytime;
  if (t === null) return 0.5;
  if (moon) return clamp01((t - DAY_TICKS) / DAY_TICKS);
  // Sunrise starts just before tick 0 (23000+): keep the sun on the left horizon.
  return clamp01((t >= 23000 ? t - 24000 : t) / DAY_TICKS);
}

/** A flash every 6–10 s while it thunders; the timer chain dies with the component. */
function useLightning(active: boolean): number {
  const [flashes, setFlashes] = useState(0);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(
        () => {
          setFlashes((n) => n + 1);
          schedule();
        },
        6000 + Math.random() * 4000,
      );
    };
    schedule();
    return () => clearTimeout(timer);
  }, [active]);
  return flashes;
}

/** The Minecraft sky: phase gradient, sun or moon on an arc, rain and lightning. */
export function Sky({ world, size = 112 }: { world: WorldState; size?: number }) {
  const drops = useMemo(
    () =>
      Array.from({ length: DROPS }, () => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.7,
        duration: 0.5 + Math.random() * 0.4,
      })),
    [],
  );
  const flashes = useLightning(world.available && world.weather === 'thunder');
  const frame = {
    width: size,
    height: size,
    borderRadius: 12,
    position: 'relative',
    overflow: 'hidden',
    flexShrink: 0,
  } as const;

  if (!world.available) {
    return (
      <div
        style={{ ...frame, background: 'var(--bg2)', opacity: 0.6 }}
        className="grid place-items-center p-2 text-center text-[11px] text-mut"
      >
        сервер вимкнено
      </div>
    );
  }

  const moon = world.phase === 'night';
  const t = arcPosition(world, moon);
  const body = size * 0.24;
  const radius = size * 0.36;
  const left = size / 2 - Math.cos(Math.PI * t) * radius - body / 2;
  const top = size * 0.78 - Math.sin(Math.PI * t) * radius * 1.7 - body / 2;
  const raining = world.weather === 'rain' || world.weather === 'thunder';

  return (
    <div style={{ ...frame, background: SKY[world.phase ?? 'day'] }}>
      <div
        data-body={moon ? 'moon' : 'sun'}
        aria-hidden
        style={{
          position: 'absolute',
          left,
          top,
          width: body,
          height: body,
          borderRadius: '50%',
          background: moon ? 'transparent' : 'var(--warn)',
          boxShadow: moon ? `-${body * 0.27}px ${body * 0.15}px 0 0 var(--warn)` : undefined,
        }}
      />
      {raining &&
        drops.map((d, i) => (
          <i
            key={i}
            data-drop
            aria-hidden
            style={{
              position: 'absolute',
              top: 0,
              left: `${d.left}%`,
              width: 2,
              height: 9,
              background: 'var(--info)',
              opacity: 0.7,
              animation: `rain ${d.duration}s linear ${d.delay}s infinite`,
            }}
          />
        ))}
      {flashes > 0 && (
        <div
          key={flashes}
          data-flash
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            background: 'var(--tx)',
            opacity: 0,
            animation: 'flash 0.5s ease-out',
          }}
        />
      )}
    </div>
  );
}
