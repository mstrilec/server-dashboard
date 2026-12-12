import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isPortInUse } from '../../src/minecraft/port-check.js';
import { createRcon } from '../../src/minecraft/rcon.js';

function packet(id: number, type: number, body: string): Buffer {
  const b = Buffer.from(body, 'utf8');
  const out = Buffer.alloc(14 + b.length);
  out.writeInt32LE(10 + b.length, 0);
  out.writeInt32LE(id, 4);
  out.writeInt32LE(type, 8);
  b.copy(out, 12);
  return out;
}

/**
 * Minimal Minecraft-style RCON server: auth with password "pw", echoes `reply:<cmd>`;
 * never answers `hang`.
 */
function fakeServer(port = 0): Promise<{ server: Server; port: number }> {
  return new Promise((resolve) => {
    const server = createServer((sock) => {
      let buf = Buffer.alloc(0);
      sock.on('error', () => undefined);
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length >= 4 && buf.length >= 4 + buf.readInt32LE(0)) {
          const len = buf.readInt32LE(0);
          const id = buf.readInt32LE(4);
          const type = buf.readInt32LE(8);
          const body = buf.subarray(12, 4 + len - 2).toString('utf8');
          buf = buf.subarray(4 + len);
          if (type === 3) sock.write(packet(body === 'pw' ? id : -1, 2, ''));
          else if (type === 2 && body !== 'hang') sock.write(packet(id, 0, `reply:${body}`));
        }
      });
    });
    server.listen(port, '127.0.0.1', () =>
      resolve({ server, port: (server.address() as { port: number }).port }),
    );
  });
}

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

describe('createRcon', () => {
  it('connects lazily and serializes commands', async () => {
    const { server, port } = await fakeServer();
    servers.push(server);
    const rcon = createRcon({ host: '127.0.0.1', port, password: 'pw' });
    const out = await Promise.all([rcon.send('list'), rcon.send('seed'), rcon.send('time')]);
    expect(out).toEqual(['reply:list', 'reply:seed', 'reply:time']);
    await rcon.close();
  });

  it('fails fast when nothing listens, then recovers on a later send', async () => {
    const probe = await fakeServer();
    const { port } = probe;
    probe.server.close();
    const rcon = createRcon({ host: '127.0.0.1', port, password: 'pw' });
    await expect(rcon.send('list')).rejects.toBeInstanceOf(Error);
    const again = await fakeServer(port);
    servers.push(again.server);
    await expect(rcon.send('list')).resolves.toBe('reply:list');
    await rcon.close();
  });

  it('a per-call timeoutMs overrides the default timeout', async () => {
    const { server, port } = await fakeServer();
    servers.push(server);
    const rcon = createRcon({ host: '127.0.0.1', port, password: 'pw' });
    const started = Date.now();
    // the default is 10 s, longer than this test's own 5 s limit
    await expect(rcon.send('hang', { timeoutMs: 100 })).rejects.toBeInstanceOf(Error);
    expect(Date.now() - started).toBeLessThan(3_000);
    await expect(rcon.send('list', { timeoutMs: 60_000 })).resolves.toBe('reply:list');
    await rcon.close();
  });

  it('rejects a wrong password', async () => {
    const { server, port } = await fakeServer();
    servers.push(server);
    const rcon = createRcon({ host: '127.0.0.1', port, password: 'nope' });
    await expect(rcon.send('list')).rejects.toBeInstanceOf(Error);
    await rcon.close();
  });
});

describe('isPortInUse', () => {
  it('detects a listener and a free port', async () => {
    const { server, port } = await fakeServer();
    expect(await isPortInUse(port)).toBe(true);
    await new Promise((r) => server.close(r));
    expect(await isPortInUse(port)).toBe(false);
  });
});
