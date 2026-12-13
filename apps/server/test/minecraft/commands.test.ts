import { describe, expect, it } from 'vitest';
import {
  InvalidInputError,
  assertNick,
  buildDeop,
  buildKick,
  buildOp,
  buildSay,
  buildTeleport,
  normalizeConsoleCommand,
} from '../../src/minecraft/commands.js';

const NICK_MSG = 'A nickname may contain only Latin letters, digits and _ (up to 16 characters)';
const CMD_MSG = 'A command must be a single line of up to 256 characters';
const COORD_MSG = 'Coordinates must be numbers within the world';

describe('assertNick', () => {
  it('accepts valid nicks', () => {
    expect(assertNick('Steve_01')).toBe('Steve_01');
    expect(assertNick('a'.repeat(16))).toHaveLength(16);
  });
  it.each(['Al ex', 'Ale;x', 'Алекс', '', 'a'.repeat(17), 'a\nb', 'Alex\n'])(
    'rejects %j',
    (nick) => {
      expect(() => assertNick(nick)).toThrow(InvalidInputError);
      expect(() => assertNick(nick)).toThrow(NICK_MSG);
    },
  );
});

describe('buildTeleport', () => {
  it('player target', () => {
    expect(buildTeleport({ who: 'ded_control', to: { player: 'Steve_01' } })).toBe(
      'tp ded_control Steve_01',
    );
  });
  it('coordinate target', () => {
    expect(buildTeleport({ who: 'ded_control', to: { x: 212, y: 64, z: -1034 } })).toBe(
      'tp ded_control 212 64 -1034',
    );
  });
  it('floors non-integers', () => {
    expect(buildTeleport({ who: 'A', to: { x: 1.9, y: 64.5, z: -0.5 } })).toBe('tp A 1 64 -1');
  });
  it.each([
    [NaN, 0, 0],
    [Infinity, 0, 0],
    [0, -Infinity, 0],
    [30000001, 0, 0],
    [0, 0, -30000001],
    [0, 2049, 0],
    [0, -2049, 0],
  ])('rejects coordinates %s %s %s', (x, y, z) => {
    expect(() => buildTeleport({ who: 'A', to: { x, y, z } })).toThrow(InvalidInputError);
    expect(() => buildTeleport({ who: 'A', to: { x, y, z } })).toThrow(COORD_MSG);
  });
  it('accepts world edge', () => {
    expect(buildTeleport({ who: 'A', to: { x: 30000000, y: -2048, z: -30000000 } })).toBe(
      'tp A 30000000 -2048 -30000000',
    );
  });
  it('rejects bad nicks on both sides', () => {
    expect(() => buildTeleport({ who: 'A;b', to: { player: 'Steve_01' } })).toThrow(NICK_MSG);
    expect(() => buildTeleport({ who: 'A', to: { player: 'St eve' } })).toThrow(NICK_MSG);
  });
});

describe('buildOp / buildDeop', () => {
  it('builds', () => {
    expect(buildOp('Steve_01')).toBe('op Steve_01');
    expect(buildDeop('Steve_01')).toBe('deop Steve_01');
  });
  it('rejects bad nick', () => {
    expect(() => buildOp('St eve')).toThrow(InvalidInputError);
    expect(() => buildDeop('Ма')).toThrow(InvalidInputError);
  });
});

describe('buildKick', () => {
  it('no reason', () => {
    expect(buildKick('Alex')).toBe('kick Alex');
    expect(buildKick('Alex', '  \n ')).toBe('kick Alex');
  });
  it('collapses newlines', () => {
    expect(buildKick('Alex', 'афк\nдовго')).toBe('kick Alex афк довго');
    expect(buildKick('Alex', 'a\r\nstop\r\n\r\nb\u0007c')).toBe('kick Alex a stop b c');
  });
  it('truncates to 100 chars', () => {
    expect(buildKick('Alex', 'x'.repeat(150))).toBe(`kick Alex ${'x'.repeat(100)}`);
  });
  it('rejects bad nick', () => {
    expect(() => buildKick('Al ex', 'x')).toThrow(NICK_MSG);
  });
});

describe('buildSay', () => {
  it('cleans and builds', () => {
    expect(buildSay('hello\nworld')).toBe('say hello world');
  });
  it('rejects empty and too long', () => {
    const msg = 'A message must be a single line of up to 256 characters';
    expect(() => buildSay(' \n ')).toThrow(msg);
    expect(() => buildSay('x'.repeat(257))).toThrow(msg);
    expect(buildSay('x'.repeat(256))).toHaveLength(260);
  });
});

describe('normalizeConsoleCommand', () => {
  it('strips one leading slash and trims', () => {
    expect(normalizeConsoleCommand('/time set day')).toBe('time set day');
    expect(normalizeConsoleCommand('  list ')).toBe('list');
    expect(normalizeConsoleCommand('//list')).toBe('/list');
  });
  it.each(['', '   ', '/', 'say a\nop Steve_01', 'say a\rb', 'x'.repeat(257)])(
    'rejects %j',
    (raw) => {
      expect(() => normalizeConsoleCommand(raw)).toThrow(InvalidInputError);
      expect(() => normalizeConsoleCommand(raw)).toThrow(CMD_MSG);
    },
  );
  it('accepts 256 chars', () => {
    expect(normalizeConsoleCommand('x'.repeat(256))).toHaveLength(256);
  });
});
