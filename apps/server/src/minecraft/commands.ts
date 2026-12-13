import type { TeleportRequest } from '@sd/shared';

export class InvalidInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidInputError';
  }
}

const NICK_RE = /^[A-Za-z0-9_]{1,16}$/;
const MAX_XZ = 30_000_000;
const MAX_Y = 2048;
const MAX_REASON = 100;
const MAX_LINE = 256;

const NICK_MSG = 'A nickname may contain only Latin letters, digits and _ (up to 16 characters)';
const COORD_MSG = 'Coordinates must be numbers within the world';
const CMD_MSG = 'A command must be a single line of up to 256 characters';
const SAY_MSG = 'A message must be a single line of up to 256 characters';

export function assertNick(nick: string): string {
  if (typeof nick !== 'string' || !NICK_RE.test(nick)) throw new InvalidInputError(NICK_MSG);
  return nick;
}

function coord(v: number, limit: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limit) {
    throw new InvalidInputError(COORD_MSG);
  }
  return Math.floor(v);
}

/** Control chars (incl. CR/LF) become spaces, whitespace runs collapse, result is trimmed. */
function cleanLine(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export function buildTeleport(req: TeleportRequest): string {
  const who = assertNick(req.who);
  if ('player' in req.to) return `tp ${who} ${assertNick(req.to.player)}`;
  const x = coord(req.to.x, MAX_XZ);
  const y = coord(req.to.y, MAX_Y);
  const z = coord(req.to.z, MAX_XZ);
  return `tp ${who} ${x} ${y} ${z}`;
}

export function buildOp(nick: string): string {
  return `op ${assertNick(nick)}`;
}

export function buildDeop(nick: string): string {
  return `deop ${assertNick(nick)}`;
}

export function buildKick(nick: string, reason?: string): string {
  const n = assertNick(nick);
  const r = cleanLine(reason ?? '')
    .slice(0, MAX_REASON)
    .trim();
  return r ? `kick ${n} ${r}` : `kick ${n}`;
}

export function buildSay(text: string): string {
  const t = cleanLine(text);
  if (t.length === 0 || t.length > MAX_LINE) throw new InvalidInputError(SAY_MSG);
  return `say ${t}`;
}

/** Console is a deliberate raw-command surface: only single-line, bounded input is enforced. */
export function normalizeConsoleCommand(raw: string): string {
  let c = typeof raw === 'string' ? raw.trim() : '';
  if (c.startsWith('/')) c = c.slice(1);
  if (c.length === 0 || c.length > MAX_LINE || /[\r\n]/.test(c)) {
    throw new InvalidInputError(CMD_MSG);
  }
  return c;
}
