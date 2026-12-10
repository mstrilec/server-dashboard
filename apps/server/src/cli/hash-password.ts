import { hashPassword } from '../auth/password.js';

// Input that arrived after the first line's newline (piped stdin delivers both lines at once).
let leftover = '';

/** Reads one line from stdin without echoing it (raw mode on a TTY, plain line otherwise). */
function readHidden(prompt: string): Promise<string> {
  const { stdin, stderr } = process;
  stderr.write(prompt);
  return new Promise((resolve, reject) => {
    let buf = '';
    const done = (err?: Error) => {
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdin.off('end', onEnd);
      stderr.write('\n');
      if (err) reject(err);
      else resolve(buf);
    };
    const feed = (text: string) => {
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]!;
        if (ch === '\r' || ch === '\n') {
          leftover = text.slice(i + 1).replace(/^\n/, '');
          return done();
        }
        if (ch === '\u0003') return done(new Error('Скасовано'));
        if (ch === '\u007f' || ch === '\b') buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    const onData = (chunk: Buffer) => feed(chunk.toString('utf8'));
    const onEnd = () => done(new Error('Немає вводу'));
    if (leftover) {
      const pending = leftover;
      leftover = '';
      if (/[\r\n]/.test(pending)) return feed(pending);
      buf = pending;
    }
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
    stdin.on('end', onEnd);
  });
}

async function main() {
  const first = await readHidden('Пароль: ');
  if (first.length < 8) throw new Error('Пароль закороткий (мінімум 8 символів)');
  const second = await readHidden('Ще раз: ');
  if (first !== second) throw new Error('Паролі не збігаються');
  // Only the hash goes to stdout so it can be piped or copied cleanly.
  process.stdout.write(`${await hashPassword(first)}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
