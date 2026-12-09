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
