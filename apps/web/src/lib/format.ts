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

/** 5100 → '1 h 25 min', 273600 → '3 d 4 h'. */
export function formatUptime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return h > 0 ? `${d} d ${h} h` : `${d} d`;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return m > 0 ? `${m} min` : 'under a minute';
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

/** Played time: 51600 → '14 h 20 min', 7500 → '2 h 05 min', 2700 → '45 min', 10800 → '3 h'; minutes floored. */
export function formatDuration(sec: number): string {
  const s = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
}
