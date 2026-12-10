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

const NICK_MSG = 'Нік може містити лише латинські літери, цифри і _ (до 16 символів)';
const CMD_MSG = 'Команда має бути одним рядком до 256 символів';
const COORD_MSG = 'Координати мають бути числами в межах світу';

describe('assertNick', () => {
  it('accepts valid nicks', () => {
    expect(assertNick('Oleh_1')).toBe('Oleh_1');
    expect(assertNick('a'.repeat(16))).toHaveLength(16);
  });
  it.each(['Ol eh', 'Ole;h', 'Олег', '', 'a'.repeat(17), 'a\nb', 'Oleh\n'])(
    'rejects %j',
    (nick) => {
      expect(() => assertNick(nick)).toThrow(InvalidInputError);
      expect(() => assertNick(nick)).toThrow(NICK_MSG);
    },
  );
});

describe('buildTeleport', () => {
  it('player target', () => {
    expect(buildTeleport({ who: 'Andrii', to: { player: 'Max' } })).toBe('tp Andrii Max');
  });
  it('coordinate target', () => {
    expect(buildTeleport({ who: 'Andrii', to: { x: 212, y: 64, z: -1034 } })).toBe(
      'tp Andrii 212 64 -1034',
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
    expect(() => buildTeleport({ who: 'A;b', to: { player: 'Max' } })).toThrow(NICK_MSG);
    expect(() => buildTeleport({ who: 'A', to: { player: 'M ax' } })).toThrow(NICK_MSG);
  });
});

describe('buildOp / buildDeop', () => {
  it('builds', () => {
    expect(buildOp('Max')).toBe('op Max');
    expect(buildDeop('Max')).toBe('deop Max');
  });
  it('rejects bad nick', () => {
    expect(() => buildOp('Ma x')).toThrow(InvalidInputError);
    expect(() => buildDeop('Ма')).toThrow(InvalidInputError);
  });
});

describe('buildKick', () => {
  it('no reason', () => {
    expect(buildKick('Oleh')).toBe('kick Oleh');
    expect(buildKick('Oleh', '  \n ')).toBe('kick Oleh');
  });
  it('collapses newlines', () => {
    expect(buildKick('Oleh', 'афк\nдовго')).toBe('kick Oleh афк довго');
    expect(buildKick('Oleh', 'a\r\nstop\r\n\r\nb\u0007c')).toBe('kick Oleh a stop b c');
  });
  it('truncates to 100 chars', () => {
    expect(buildKick('Oleh', 'x'.repeat(150))).toBe(`kick Oleh ${'x'.repeat(100)}`);
  });
  it('rejects bad nick', () => {
    expect(() => buildKick('Ol eh', 'x')).toThrow(NICK_MSG);
  });
});

describe('buildSay', () => {
  it('cleans and builds', () => {
    expect(buildSay('hello\nworld')).toBe('say hello world');
  });
  it('rejects empty and too long', () => {
    const msg = 'Повідомлення має бути одним рядком до 256 символів';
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
  it.each(['', '   ', '/', 'say a\nop Max', 'say a\rb', 'x'.repeat(257)])('rejects %j', (raw) => {
    expect(() => normalizeConsoleCommand(raw)).toThrow(InvalidInputError);
    expect(() => normalizeConsoleCommand(raw)).toThrow(CMD_MSG);
  });
  it('accepts 256 chars', () => {
    expect(normalizeConsoleCommand('x'.repeat(256))).toHaveLength(256);
  });
});
