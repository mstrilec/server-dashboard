import { Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import type { LogsDocker } from './client.js';

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

/** A line longer than this (no newline in sight) is emitted in pieces of this size. */
const MAX_LINE = 64 * 1024;
const BREAK = /\r\n|\r|\n/;

/**
 * Splits a byte/text stream into lines; `\n`, `\r\n` and a lone `\r` (progress redraws) all
 * end a line. Strips ANSI escape sequences.
 */
export class LineSplitter {
  private rest = '';
  private readonly decoder = new StringDecoder('utf8');

  push(chunk: Buffer | string): string[] {
    let text = this.rest + (typeof chunk === 'string' ? chunk : this.decoder.write(chunk));
    // A trailing \r may be the first half of \r\n: decide when the next chunk comes.
    const held = text.endsWith('\r') ? '\r' : '';
    if (held) text = text.slice(0, -1);
    const parts = text.split(BREAK);
    let rest = parts.pop() ?? '';
    while (rest.length > MAX_LINE) {
      parts.push(rest.slice(0, MAX_LINE));
      rest = rest.slice(MAX_LINE);
    }
    this.rest = rest + held;
    return parts.map(clean);
  }

  flush(): string[] {
    const text = (this.rest + this.decoder.end()).replace(/\r$/, '');
    this.rest = '';
    return text ? text.split(BREAK).map(clean) : [];
  }
}

const clean = (line: string) => line.replace(/\r/g, '').replace(ANSI, '');

export interface StreamLogsOptions {
  /** Initial tail; omit together with `since` for the whole log. */
  tail?: number;
  /** Only output since this unix time (seconds). */
  since?: number;
  onLines: (lines: string[]) => void;
  /** Called once when the docker stream ends or fails after it was established. */
  onEnd?: () => void;
}

/** Follows a container's logs. Resolves to a function that stops the stream. */
export async function streamLogs(
  docker: LogsDocker,
  containerId: string,
  opts: StreamLogsOptions,
): Promise<() => void> {
  const container = docker.getContainer(containerId);
  const info = await container.inspect();
  const stream = await container.logs({
    follow: true,
    stdout: true,
    stderr: true,
    ...(opts.tail === undefined ? {} : { tail: opts.tail }),
    ...(opts.since === undefined ? {} : { since: opts.since }),
  });

  const splitters: LineSplitter[] = [];
  const sink = () => {
    const splitter = new LineSplitter();
    splitters.push(splitter);
    return new Writable({
      write(chunk: Buffer, _enc, cb) {
        const lines = splitter.push(chunk);
        if (lines.length) opts.onLines(lines);
        cb();
      },
    });
  };

  if (info.Config?.Tty) {
    const out = sink();
    stream.on('data', (c: Buffer | string) => out.write(c));
  } else {
    docker.modem.demuxStream(stream, sink(), sink());
  }

  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    for (const s of splitters) {
      const lines = s.flush();
      if (lines.length) opts.onLines(lines);
    }
    opts.onEnd?.();
  };
  stream.on('end', finish);
  stream.on('error', finish);
  stream.on('close', finish);

  return () => {
    stopped = true;
    (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
  };
}
