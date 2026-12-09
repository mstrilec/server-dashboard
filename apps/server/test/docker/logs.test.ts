import { PassThrough, Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import type { LogsDocker } from '../../src/docker/client.js';
import { LineSplitter, streamLogs } from '../../src/docker/logs.js';

describe('LineSplitter', () => {
  it('joins chunks split mid-line', () => {
    const s = new LineSplitter();
    expect(s.push('ab')).toEqual([]);
    expect(s.push('c\nde\n')).toEqual(['abc', 'de']);
    expect(s.flush()).toEqual([]);
  });

  it('strips CR and ANSI codes, flushes the trailing partial line', () => {
    const s = new LineSplitter();
    expect(s.push(Buffer.from('\x1b[32mok\x1b[0m\r\npart'))).toEqual(['ok']);
    expect(s.flush()).toEqual(['part']);
  });
});

function fakeDocker(tty: boolean, stream: PassThrough): { docker: LogsDocker; opts: unknown[] } {
  const opts: unknown[] = [];
  const docker: LogsDocker = {
    getContainer: () => ({
      inspect: async () => ({ Config: { Tty: tty } }),
      logs: async (o) => {
        opts.push(o);
        return stream;
      },
    }),
    modem: {
      demuxStream: (_s, out: Writable) => {
        // Pretend the whole raw stream is stdout.
        stream.on('data', (c: Buffer) => out.write(c));
      },
    },
  };
  return { docker, opts };
}

describe('streamLogs', () => {
  it('requests follow+tail and emits lines (raw tty stream)', async () => {
    const stream = new PassThrough();
    const { docker, opts } = fakeDocker(true, stream);
    const onLines = vi.fn();
    const stop = await streamLogs(docker, 'c1', { tail: 500, onLines });
    expect(opts[0]).toEqual({ follow: true, stdout: true, stderr: true, tail: 500 });
    stream.write('a\nb\n');
    expect(onLines).toHaveBeenCalledWith(['a', 'b']);
    stop();
    expect(stream.destroyed).toBe(true);
  });

  it('passes `since` instead of tail when resuming', async () => {
    const stream = new PassThrough();
    const { docker, opts } = fakeDocker(true, stream);
    await streamLogs(docker, 'c1', { since: 1700000000, onLines: vi.fn() });
    expect(opts[0]).toEqual({ follow: true, stdout: true, stderr: true, since: 1700000000 });
  });

  it('demultiplexes non-tty streams', async () => {
    const stream = new PassThrough();
    const { docker } = fakeDocker(false, stream);
    const onLines = vi.fn();
    await streamLogs(docker, 'c1', { tail: 10, onLines });
    stream.write('x\n');
    expect(onLines).toHaveBeenCalledWith(['x']);
  });
});
