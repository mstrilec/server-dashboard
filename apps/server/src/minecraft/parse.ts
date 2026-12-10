const NUM = String.raw`(-?\d+(?:\.\d+)?)[dDfF]?`;
const POS_RE = new RegExp(String.raw`\[\s*${NUM}\s*,\s*${NUM}\s*,\s*${NUM}\s*\]`);
const LIST_RE = /There are (\d+) of a max of (\d+) players online:(.*)/;
const DIMENSION_RE = /"([a-z0-9_.-]+:[a-z0-9_./-]+)"/;
const MEAN_TPS_RE = /Mean TPS:\s*(\d+(?:\.\d+)?)/;
const TPS_RE = /(\d+(?:\.\d+)?)\s*TPS/;

/** Removes Minecraft formatting codes (`§` + one character). */
export function stripFormatting(s: string): string {
  return s.replace(/§./gs, '');
}

export function parseList(s: string): { online: number; max: number; names: string[] } | null {
  const m = LIST_RE.exec(stripFormatting(s));
  if (!m) return null;
  const names = (m[3] ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter((n) => n.length > 0);
  return { online: Number(m[1]), max: Number(m[2]), names };
}

export function parsePos(s: string): { x: number; y: number; z: number } | null {
  const m = POS_RE.exec(stripFormatting(s));
  if (!m) return null;
  return {
    x: Math.floor(Number(m[1])),
    y: Math.floor(Number(m[2])),
    z: Math.floor(Number(m[3])),
  };
}

export function parseDimension(s: string): string | null {
  return DIMENSION_RE.exec(stripFormatting(s))?.[1] ?? null;
}

/** Parses `neoforge tps` output; rounds to one decimal place. */
export function parseTps(s: string): number | null {
  const clean = stripFormatting(s);
  const m = MEAN_TPS_RE.exec(clean) ?? TPS_RE.exec(clean);
  if (!m) return null;
  return Math.round(Number(m[1]) * 10) / 10;
}
