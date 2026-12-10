const AVATAR_TONES = ['ac', 'ok', 'warn', 'info', 'c2'] as const;

export type AvatarTone = (typeof AVATAR_TONES)[number];

/** The same nick always gets the same colour (a theme variable name). */
export function avatarTone(nick: string): AvatarTone {
  let h = 0;
  for (const ch of nick) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length]!;
}
