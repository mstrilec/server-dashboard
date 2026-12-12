import { describe, expect, it } from 'vitest';
import { parseLogLine, parseLogTime } from '../../src/history/parse.js';

const MS = '[net.minecraft.server.MinecraftServer/]';
const line = (body: string, stamp = '10Dec2026 11:13:39.136', level = 'INFO') =>
  `[${stamp}] [Server thread/${level}] ${MS}: ${body}`;
const AT = Date.UTC(2026, 11, 10, 11, 13, 39, 136);

describe('parseLogTime', () => {
  it('parses a stamp in UTC', () => {
    expect(parseLogTime('10Dec2026 11:13:39.136', 'UTC')).toBe(AT);
  });
  it('honours the timezone argument', () => {
    expect(parseLogTime('10Dec2026 11:13:39.136', 'Europe/Kyiv')).toBe(
      Date.UTC(2026, 11, 10, 9, 13, 39, 136),
    );
  });
  it('returns null for malformed stamps and unknown months', () => {
    expect(parseLogTime('garbage', 'UTC')).toBeNull();
    expect(parseLogTime('10Foo2026 11:13:39.136', 'UTC')).toBeNull();
    expect(parseLogTime('10Dec2026 11:13:39', 'UTC')).toBeNull();
  });
});

describe('parseLogLine', () => {
  it('parses join and leave', () => {
    expect(parseLogLine(line('ded_control joined the game'), 'UTC')).toEqual({
      kind: 'join',
      at: AT,
      player: 'ded_control',
    });
    expect(parseLogLine(line('Steve_01 left the game'), 'UTC')).toEqual({
      kind: 'leave',
      at: AT,
      player: 'Steve_01',
    });
  });

  it('parses chat, including Not Secure and cyrillic', () => {
    expect(parseLogLine(line('<ded_control> discord?'), 'UTC')).toEqual({
      kind: 'chat',
      at: AT,
      player: 'ded_control',
      text: 'discord?',
    });
    expect(parseLogLine(line('[Not Secure] <Alex> привіт, як справи?'), 'UTC')).toEqual({
      kind: 'chat',
      at: AT,
      player: 'Alex',
      text: 'привіт, як справи?',
    });
  });

  it('keeps chat text verbatim', () => {
    const text = '  a  <b> [c] 😀  x';
    const ev = parseLogLine(line(`<Alex> ${text}`), 'UTC');
    expect(ev).toMatchObject({ kind: 'chat', text });
  });

  it('rejects a chat or join with an invalid nick', () => {
    expect(parseLogLine(line('<bad nick> hi'), 'UTC')).toBeNull();
    expect(parseLogLine(line('<a_very_long_nick_over_16> hi'), 'UTC')).toBeNull();
    expect(parseLogLine(line('bad nick joined the game'), 'UTC')).toBeNull();
    expect(parseLogLine(line('bad-nick left the game'), 'UTC')).toBeNull();
    expect(parseLogLine(line('bad-nick has made the advancement [X]'), 'UTC')).toBeNull();
  });

  it('parses advancements with brackets in the title', () => {
    expect(
      parseLogLine(
        line('ded_control has made the advancement [One Recipe (+2) To Rule Them All]'),
        'UTC',
      ),
    ).toEqual({
      kind: 'advancement',
      at: AT,
      player: 'ded_control',
      title: 'One Recipe (+2) To Rule Them All',
      type: 'advancement',
    });
    expect(parseLogLine(line('Alex has reached the goal [Hot Tourist]'), 'UTC')).toMatchObject({
      type: 'goal',
      title: 'Hot Tourist',
    });
    expect(
      parseLogLine(
        line('ded_control has completed the challenge [Resource Goes BRRRRRR!!!]'),
        'UTC',
      ),
    ).toMatchObject({ kind: 'advancement', type: 'challenge', title: 'Resource Goes BRRRRRR!!!' });
  });

  it('parses lag warnings', () => {
    expect(
      parseLogLine(
        line(
          "Can't keep up! Is the server overloaded? Running 20343ms or 406 ticks behind",
          '10Dec2026 11:14:15.168',
          'WARN',
        ),
        'UTC',
      ),
    ).toEqual({
      kind: 'lag',
      at: Date.UTC(2026, 11, 10, 11, 14, 15, 168),
      behindMs: 20343,
      ticks: 406,
    });
  });

  it('parses server start and stop', () => {
    expect(
      parseLogLine(
        '[10Dec2026 10:10:13.110] [Server thread/INFO] [net.minecraft.server.dedicated.DedicatedServer/]: Starting minecraft server version 1.21.1',
        'UTC',
      ),
    ).toEqual({ kind: 'server_start', at: Date.UTC(2026, 11, 10, 10, 10, 13, 110) });
    expect(parseLogLine(line('Stopping server'), 'UTC')).toEqual({ kind: 'server_stop', at: AT });
    expect(parseLogLine(line('Stopping the server'), 'UTC')).toBeNull();
  });

  it('tolerates CRLF and trailing whitespace', () => {
    expect(parseLogLine(line('Alex left the game') + '\r', 'UTC')).toMatchObject({ kind: 'leave' });
    expect(parseLogLine(line('Alex left the game') + '  \r', 'UTC')).toMatchObject({
      kind: 'leave',
    });
  });

  it('ignores other loggers, threads, commands and garbage', () => {
    expect(
      parseLogLine('[10Dec2026 11:13:39.136] [KubeJS Server/INFO]: Alex joined the game', 'UTC'),
    ).toBeNull();
    expect(
      parseLogLine(
        '[10Dec2026 11:13:39.136] [Server thread/INFO] [net.minecraft.server.other.Thing/]: Alex joined the game',
        'UTC',
      ),
    ).toBeNull();
    expect(
      parseLogLine(line('[ded_control: Set own game mode to Creative Mode]'), 'UTC'),
    ).toBeNull();
    expect(parseLogLine('', 'UTC')).toBeNull();
    expect(parseLogLine('totally not a log line', 'UTC')).toBeNull();
  });
});
