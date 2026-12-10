import { zonedToUtc } from '@sd/shared';

export type AdvancementType = 'advancement' | 'goal' | 'challenge';

export type LogEvent =
  | { kind: 'join' | 'leave'; at: number; player: string }
  | { kind: 'chat'; at: number; player: string; text: string }
  | { kind: 'advancement'; at: number; player: string; title: string; type: AdvancementType }
  | { kind: 'lag'; at: number; behindMs: number; ticks: number }
  | { kind: 'server_start' | 'server_stop'; at: number };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STAMP_RE = /^(\d{2})([A-Za-z]{3})(\d{4}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})$/;
const NICK_RE = /^[A-Za-z0-9_]{1,16}$/;
const LINE_RE = /^\[([^\]]+)\] \[Server thread\/[A-Z]+\] \[([^\]]+)\]: (.*)$/s;
const CHAT_RE = /^(?:\[Not Secure\] )?<([^>]*)> (.*)$/s;
const ADVANCEMENT_RE =
  /^(\S+) has (made the advancement|reached the goal|completed the challenge) \[(.+)\]$/;
const LAG_RE = /Running (\d+)ms or (\d+) ticks behind/;

const ADVANCEMENT_TYPES: Record<string, AdvancementType> = {
  'made the advancement': 'advancement',
  'reached the goal': 'goal',
  'completed the challenge': 'challenge',
};

const MINECRAFT_LOGGER = 'net.minecraft.server.MinecraftServer/';
const DEDICATED_LOGGER = 'net.minecraft.server.dedicated.DedicatedServer/';

/** Parses `10Dec2026 11:13:39.136` as wall-clock time in `tz`; null when malformed. */
export function parseLogTime(stamp: string, tz: string): number | null {
  const m = STAMP_RE.exec(stamp);
  if (!m) return null;
  const month = MONTHS.indexOf(m[2]!) + 1;
  if (month === 0) return null;
  const base = zonedToUtc(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), tz);
  return base + Number(m[6]) * 1000 + Number(m[7]);
}

export function parseLogLine(line: string, tz: string): LogEvent | null {
  const m = LINE_RE.exec(line.trimEnd());
  if (!m) return null;
  const logger = m[2]!;
  const msg = m[3]!;
  if (logger !== MINECRAFT_LOGGER && logger !== DEDICATED_LOGGER) return null;

  if (logger === DEDICATED_LOGGER) {
    if (!msg.startsWith('Starting minecraft server version')) return null;
    const at = parseLogTime(m[1]!, tz);
    return at === null ? null : { kind: 'server_start', at };
  }

  const at = parseLogTime(m[1]!, tz);
  if (at === null) return null;

  if (msg === 'Stopping server') return { kind: 'server_stop', at };

  const chat = CHAT_RE.exec(msg);
  if (chat) {
    return NICK_RE.test(chat[1]!) ? { kind: 'chat', at, player: chat[1]!, text: chat[2]! } : null;
  }

  const lag = LAG_RE.exec(msg);
  if (lag) return { kind: 'lag', at, behindMs: Number(lag[1]), ticks: Number(lag[2]) };

  const adv = ADVANCEMENT_RE.exec(msg);
  if (adv) {
    return NICK_RE.test(adv[1]!)
      ? {
          kind: 'advancement',
          at,
          player: adv[1]!,
          title: adv[3]!,
          type: ADVANCEMENT_TYPES[adv[2]!]!,
        }
      : null;
  }

  const presence = /^(\S+) (joined|left) the game$/.exec(msg);
  if (presence && NICK_RE.test(presence[1]!)) {
    return { kind: presence[2] === 'joined' ? 'join' : 'leave', at, player: presence[1]! };
  }
  return null;
}
