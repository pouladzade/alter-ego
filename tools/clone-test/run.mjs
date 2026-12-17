#!/usr/bin/env node
// Runs the clone test from the built API. Run `pnpm build` first.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const entry = new URL('../../apps/api/dist/clone-test/cli.js', import.meta.url);
if (!existsSync(entry)) {
  console.error('The API is not built. Run `pnpm build` first.');
  process.exit(2);
}
const { main } = createRequire(import.meta.url)(entry.pathname);
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
