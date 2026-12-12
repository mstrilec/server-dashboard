const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** 2576980378 → '2.4 GB'; one decimal below 10, whole numbers above. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  let v = n;
  let i = 0;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  const num = i > 0 && v < 10 ? String(Number(v.toFixed(1))) : String(Math.round(v));
  return `${num} ${UNITS[i]}`;
}

/** 5100 → '1 год 25 хв', 273600 → '3 дн 4 год'. */
export function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return h > 0 ? `${d} дн ${h} год` : `${d} дн`;
  if (h > 0) return m > 0 ? `${h} год ${m} хв` : `${h} год`;
  return m > 0 ? `${m} хв` : 'менше хвилини';
}

const DIMENSIONS: Record<string, string> = {
  overworld: 'Overworld',
  the_nether: 'Nether',
  the_end: 'End',
};

/** 'minecraft:the_nether' → 'Nether'; modded ids → the part after ':'. */
export function formatDimension(id: string): string {
  const name = id.slice(id.indexOf(':') + 1);
  return DIMENSIONS[name] ?? name;
}

const RATE_UNITS = ['B/s', 'KB/s', 'MB/s', 'GB/s'] as const;

/** Bytes per second in decimal units: 1234567 → '1.2 MB/s', 512 → '512 B/s'. */
export function formatRate(bps: number): string {
  if (!Number.isFinite(bps) || bps < 0) return '—';
  if (bps < 1000) return `${Math.round(bps)} B/s`;
  let v = bps;
  let i = 0;
  // 999.96 KB/s would round to «1000.0 KB/s»: carry before rounding.
  while (v >= 999.95 && i < RATE_UNITS.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(1)} ${RATE_UNITS[i]}`;
}

/** 1 контейнер, 3 контейнери, 5 контейнерів. */
export function plural(n: number, one: string, few: string, many: string): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return one;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return few;
  return many;
}

/** Played time: 51600 → '14 г 20 хв', 2700 → '45 хв', 10800 → '3 г'; minutes floored. */
export function formatDuration(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m} хв`;
  return m > 0 ? `${h} г ${m} хв` : `${h} г`;
}
