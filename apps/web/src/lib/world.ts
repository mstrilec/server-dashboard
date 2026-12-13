import type { WorldPhase, WorldState, WorldWeather } from '@sd/shared';

const PHASE: Record<WorldPhase, { glyph: string; word: string }> = {
  day: { glyph: '☀', word: 'day' },
  sunset: { glyph: '◐', word: 'sunset' },
  night: { glyph: '☾', word: 'night' },
  sunrise: { glyph: '◑', word: 'sunrise' },
};

const WEATHER: Record<WorldWeather, string> = {
  clear: 'clear',
  rain: 'rain',
  thunder: 'thunder',
};

/** The phase glyph for the compact (phone) indicator; empty when there is no data yet. */
export function worldGlyph(w: WorldState | undefined): string {
  if (!w) return '';
  return w.available && w.phase ? PHASE[w.phase].glyph : '○';
}

/** One line for the top bar and the world window: `☾ night · rain · day 1462`. */
export function worldLabel(w: WorldState | undefined): string {
  if (!w) return '';
  if (!w.available) return 'mc off';
  const parts: string[] = [];
  if (w.phase) parts.push(`${PHASE[w.phase].glyph} ${PHASE[w.phase].word}`);
  if (w.weather) parts.push(WEATHER[w.weather]);
  if (w.day !== null) parts.push(`day ${w.day}`);
  return parts.join(' · ');
}
