import type { WorldPhase, WorldState, WorldWeather } from '@sd/shared';

const PHASE: Record<WorldPhase, { glyph: string; word: string }> = {
  day: { glyph: '☀', word: 'день' },
  sunset: { glyph: '◐', word: 'захід' },
  night: { glyph: '☾', word: 'ніч' },
  sunrise: { glyph: '◑', word: 'світанок' },
};

const WEATHER: Record<WorldWeather, string> = {
  clear: 'ясно',
  rain: 'дощ',
  thunder: 'гроза',
};

/** The phase glyph for the compact (phone) indicator; empty when there is no data yet. */
export function worldGlyph(w: WorldState | undefined): string {
  if (!w) return '';
  return w.available && w.phase ? PHASE[w.phase].glyph : '○';
}

/** One line for the top bar and the world window: `☾ ніч · дощ · день 1462`. */
export function worldLabel(w: WorldState | undefined): string {
  if (!w) return '';
  if (!w.available) return 'mc вимкнено';
  const parts: string[] = [];
  if (w.phase) parts.push(`${PHASE[w.phase].glyph} ${PHASE[w.phase].word}`);
  if (w.weather) parts.push(WEATHER[w.weather]);
  if (w.day !== null) parts.push(`день ${w.day}`);
  return parts.join(' · ');
}
