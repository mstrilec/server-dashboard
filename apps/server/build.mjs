// Bundles the server into dist/main.js for plain `node`.
// Workspace packages (@sd/shared) export TypeScript source, so they are inlined;
// every npm dependency stays external and is loaded from node_modules at runtime
// (native ones like better-sqlite3 and argon2 can't be bundled anyway).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const external = Object.entries(pkg.dependencies ?? {})
  .filter(([, range]) => !String(range).startsWith('workspace:'))
  .map(([name]) => name);

await build({
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  external,
  charset: 'utf8',
  logLevel: 'info',
});
