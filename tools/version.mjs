#!/usr/bin/env node
// Keeps every workspace package on the same version.
//   node tools/version.mjs check          fail if the versions differ
//   node tools/version.mjs bump 0.2.0     set the version everywhere
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const files = [
  'package.json',
  'apps/api/package.json',
  'apps/web/package.json',
  'apps/desktop/package.json',
  'packages/shared/package.json',
  'packages/storage/package.json',
];
const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));
// The version the app reports about itself (health, logs).
const SOURCE = 'packages/shared/src/health.ts';
const IN_SOURCE = /export const appVersion = '([^']*)';/;
const sourceVersion = () => IN_SOURCE.exec(readFileSync(join(root, SOURCE), 'utf8'))?.[1];
const semver = /^\d+\.\d+\.\d+$/;

const [command, value] = process.argv.slice(2);
if (command === 'check') {
  const versions = [...files.map((f) => [f, read(f).version]), [SOURCE, sourceVersion()]];
  const first = versions[0][1];
  const bad = versions.filter(([, v]) => v !== first || !semver.test(v));
  if (bad.length > 0) {
    console.error('version mismatch or invalid semver:', Object.fromEntries(versions));
    process.exit(1);
  }
  console.log(`all packages are at ${first}`);
} else if (command === 'bump' && value && semver.test(value)) {
  for (const f of files) {
    const pkg = read(f);
    pkg.version = value;
    writeFileSync(join(root, f), `${JSON.stringify(pkg, null, 2)}\n`);
  }
  const source = readFileSync(join(root, SOURCE), 'utf8');
  writeFileSync(
    join(root, SOURCE),
    source.replace(IN_SOURCE, `export const appVersion = '${value}';`),
  );
  console.log(`set every package to ${value}; now update CHANGELOG.md and tag v${value}`);
} else {
  console.error('usage: node tools/version.mjs check | bump <major.minor.patch>');
  process.exit(2);
}
