import type { Mood } from '../../lib/mood';

/** 16×16 server tower with a face; '.' is transparent, letters are SPRITE_PALETTE keys. */
export const SPRITES: Record<Mood, string[]> = {
  calm: [
    '................',
    '...kkkkkkkkkk...',
    '...kbbbbbbbbk...',
    '...kbllllllbk...',
    '...kbbbbbbbbk...',
    '...kbebbbbebk...',
    '...kbebbbbebk...',
    '...kbbbmmbbbk...',
    '...kbbbbbbbbk...',
    '...kbllllllbk...',
    '...kbbbbbbgbk...',
    '...kbllllllbk...',
    '...kbbbbbbbbk...',
    '...kkkkkkkkkk...',
    '....kk....kk....',
    '................',
  ],
  sweat: [
    '................',
    '...kkkkkkkkkk..s',
    '...kbbbbbbbbk.ss',
    '...kbllllllbk.ss',
    '...kbbbbbbbbk...',
    '...kbebbbbebk...',
    '...kbbebbebbk.s.',
    '...kbbbbbbbbk...',
    '...kbbkkkkbbk...',
    '...kbllllllbk...',
    '...kbbbbbbrbk...',
    '...kbllllllbk...',
    '...kbbbbbbbbk...',
    '...kkkkkkkkkk...',
    '....kk....kk....',
    '................',
  ],
  sleep: [
    '................',
    '...kkkkkkkkkk...',
    '...kbbbbbbbbk...',
    '...kbllllllbk...',
    '...kbbbbbbbbk...',
    '...kbbbbbbbbk...',
    '...kbeebbeebk...',
    '...kbbbbbbbbk...',
    '...kbbbmbbbbk...',
    '...kbllllllbk...',
    '...kbbbbbbibk...',
    '...kbllllllbk...',
    '...kbbbbbbbbk...',
    '...kkkkkkkkkk...',
    '....kk....kk....',
    '................',
  ],
};

/** Calm with the eyes closed (rows 5–6), shown for a moment while blinking. */
export const SPRITE_BLINK: string[] = SPRITES.calm.map((row, y) =>
  y === 5 ? '...kbbbbbbbbk...' : y === 6 ? '...kbeebbeebk...' : row,
);

export const SPRITE_PALETTE: Record<string, string> = {
  k: 'var(--bg2)',
  b: 'var(--s1)',
  l: 'var(--line)',
  e: 'var(--tx)',
  m: 'var(--ac2)',
  g: 'var(--ok)',
  r: 'var(--bad)',
  s: 'var(--info)',
  i: 'var(--mut)',
};
