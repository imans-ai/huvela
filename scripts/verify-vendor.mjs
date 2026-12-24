#!/usr/bin/env node
/**
 * Checks that the `@imans/*` tarballs in `vendor/` are exactly the ones their locks describe
 * (`vendor/*.lock.json`: size and sha256), and that no tarball is outside a lock.
 *
 * The App Shell and the Host are not on npm yet, so they arrive as packed artifacts. pnpm's lockfile
 * protects an install; this check protects the files in the tree.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VENDOR = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'vendor');
const files = readdirSync(VENDOR);
const problems = [];
const listed = new Set();

for (const lockFile of files.filter(file => file.endsWith('.lock.json'))) {
  const lock = JSON.parse(readFileSync(join(VENDOR, lockFile), 'utf8'));
  for (const entry of lock.packages) {
    listed.add(entry.file);
    const path = join(VENDOR, entry.file);
    if (!existsSync(path)) {
      problems.push(`${entry.file} is in ${lockFile} but not in vendor/`);
      continue;
    }
    const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
    if (statSync(path).size !== entry.bytes || hash !== entry.sha256) problems.push(`${entry.file} does not match ${lockFile}`);
    else console.log(`✓ ${entry.name}@${entry.version}`);
  }
}
for (const file of files.filter(name => name.endsWith('.tgz'))) if (!listed.has(file)) problems.push(`${file} is in no lock`);
if (listed.size === 0) problems.push('vendor/ has no lock');

for (const problem of problems) console.error(`✗ ${problem}`);
process.exit(problems.length > 0 ? 1 : 0);
