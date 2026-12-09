import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type ITheme } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';

export type LineKind = 'panel' | 'error' | 'warn' | 'join' | null;

// A leading "[19:14:40]" or NeoForge's "[09Dec2026 19:14:40.123]".
const TIMESTAMP = /^\[[^\]]*\d{2}:\d{2}:\d{2}[^\]]*\]/;
// The level tag right after the timestamp: "[Server thread/WARN]".
const LEVEL = /^\s*\[[^\]]*\/(WARN|ERROR)\]/;
// "…]: Oleh joined the game" — a nick, not chat ("<Oleh> joined the game").
const JOINED = /\]: [A-Za-z0-9_]{1,16} joined the game$/;
// C0 and C1 controls: xterm reads 0x9b as CSI and 0x9d as OSC, like ESC [ and ESC ].
// eslint-disable-next-line no-control-regex
const RAW_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * Which highlight a log line gets. Only the server's own parts count (the
 * panel echo that starts the line, the level tag, the join message), so a
 * player typing «[Панель]» or «ERROR» in chat stays plain.
 */
export function classifyLine(line: string): LineKind {
  if (line.startsWith('[Панель] ')) return 'panel';
  const rest = line.replace(TIMESTAMP, '');
  const level = LEVEL.exec(rest)?.[1];
  if (level === 'ERROR') return 'error';
  if (level === 'WARN') return 'warn';
  if (JOINED.test(rest)) return 'join';
  return null;
}

export interface ConsolePalette {
  lamp: string;
  moss: string;
  red: string;
  dim: string;
}

function sgr(hex: string): string {
  const v = hex.trim().replace('#', '');
  const n = parseInt(v.length === 3 ? [...v].map((c) => c + c).join('') : v, 16);
  return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m`;
}

const RESET_FG = '\x1b[39m';

/**
 * A log line as terminal text: stray control characters dropped (the server
 * already strips colour codes), the timestamp dimmed, the rest coloured by kind.
 */
export function colorizeLine(line: string, palette: ConsolePalette): string {
  const clean = line.replace(RAW_CONTROL, '');
  const stamp = TIMESTAMP.exec(clean)?.[0] ?? '';
  const rest = clean.slice(stamp.length);
  const kind = classifyLine(clean);
  const color =
    kind === 'panel' || kind === 'warn'
      ? palette.lamp
      : kind === 'error'
        ? palette.red
        : kind === 'join'
          ? palette.moss
          : null;
  const head = stamp ? `${sgr(palette.dim)}${stamp}${RESET_FG}` : '';
  const body = color && rest ? `${sgr(color)}${rest}${RESET_FG}` : rest;
  return head + body;
}

/**
 * What changed between two snapshots of a capped log buffer
 * (`next` = the tail of `prev` + new lines). `reset` means start over with `next`.
 */
export function logDelta(prev: string[], next: string[]): { reset: boolean; added: string[] } {
  if (next === prev) return { reset: false, added: [] };
  if (prev.length === 0) return { reset: false, added: next };
  if (next.length === 0) return { reset: true, added: [] };
  // Fewest dropped lines first: the old buffer's tail must open the new one.
  for (let dropped = 0; dropped < prev.length; dropped++) {
    const overlap = prev.length - dropped;
    if (overlap > next.length) continue;
    let same = true;
    for (let i = 0; i < overlap; i++) {
      if (next[i] !== prev[dropped + i]) {
        same = false;
        break;
      }
    }
    if (same) return { reset: false, added: next.slice(overlap) };
  }
  return { reset: true, added: next };
}

const FONT_FAMILY = "'JetBrains Mono', ui-monospace, monospace";
const FONT_SIZE = 12.5;
const HIDE_CURSOR = '\x1b[?25l';

function cssVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
  return style.getPropertyValue(name).trim() || fallback;
}

function readTokens() {
  const s = getComputedStyle(document.documentElement);
  const palette: ConsolePalette = {
    lamp: cssVar(s, '--lamp', '#F0B23E'),
    moss: cssVar(s, '--moss', '#6FA35B'),
    // --red itself is too dark for 12px text on the console background.
    red: cssVar(s, '--red-text', '#E58A77'),
    dim: cssVar(s, '--console-dim', '#5E6A80'),
  };
  const theme: ITheme = {
    background: cssVar(s, '--console', '#121823'),
    foreground: cssVar(s, '--console-text', '#B9C2D3'),
    cursor: 'transparent',
    cursorAccent: 'transparent',
    selectionBackground: palette.lamp,
    selectionForeground: cssVar(s, '--on-lamp', '#2A1E05'),
  };
  return { palette, theme };
}

/** Read-only live console (xterm). Appends new lines; starts over when the buffer resets. */
export function Console({
  lines,
  className,
  label = 'Консоль',
}: {
  lines: string[];
  className?: string;
  label?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [term, setTerm] = useState<{ terminal: Terminal; palette: ConsolePalette } | null>(null);
  const written = useRef<string[]>([]);
  const empty = useRef(true);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    const mount = () => {
      if (disposed) return;
      const { palette, theme } = readTokens();
      const terminal = new Terminal({
        disableStdin: true,
        cursorBlink: false,
        cursorInactiveStyle: 'none',
        fontFamily: FONT_FAMILY,
        fontSize: FONT_SIZE,
        lineHeight: 1.3,
        scrollback: 5000,
        theme,
        allowTransparency: false,
      });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(el);
      terminal.write(HIDE_CURSOR);
      const refit = () => {
        try {
          fit.fit();
        } catch {
          // hidden or zero-size container: try again on the next resize
        }
      };
      refit();
      const observer = new ResizeObserver(refit);
      observer.observe(el);
      written.current = [];
      empty.current = true;
      setTerm({ terminal, palette });
      cleanup = () => {
        observer.disconnect();
        terminal.dispose();
      };
    };

    // xterm measures the glyph width once; wait for the self-hosted font first.
    const spec = `${FONT_SIZE}px 'JetBrains Mono'`;
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (fonts && !fonts.check(spec)) {
      fonts.load(spec).then(mount, mount);
    } else {
      mount();
    }

    return () => {
      disposed = true;
      cleanup();
      setTerm(null);
    };
  }, []);

  useEffect(() => {
    if (!term) return;
    const { terminal, palette } = term;
    const { reset, added } = logDelta(written.current, lines);
    if (reset) {
      terminal.reset();
      terminal.write(HIDE_CURSOR);
      empty.current = true;
    }
    if (added.length > 0) {
      const text = added.map((l) => colorizeLine(l, palette)).join('\r\n');
      terminal.write(empty.current ? text : `\r\n${text}`);
      empty.current = false;
    }
    written.current = lines;
  }, [term, lines]);

  return (
    <div
      role="log"
      aria-label={label}
      className={cn('min-h-0 overflow-hidden rounded-md bg-console py-3 pl-3.5', className)}
    >
      <div ref={host} className="h-full w-full" />
    </div>
  );
}
