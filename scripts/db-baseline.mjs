#!/usr/bin/env node
/**
 * Rebuilds drizzle-kit's snapshot baseline (`packages/huvela/drizzle/meta`) from the committed
 * migrations: a journal that lists every `NNNN_*.sql` with its number as its index, and one
 * snapshot of the schema in code, named after the last migration. From there
 * `pnpm db:generate --name <name>` diffs against the baseline and numbers the new file one above
 * the last, so the Host applies migrations in filename order.
 *
 * Needed only when a migration was written by hand. Run it when the committed SQL and the schema in
 * code agree (the drift test in `test/db/migrations.test.ts` is green):
 *
 *   node scripts/db-baseline.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = 'packages/huvela';
const OUT = join(PACKAGE, 'drizzle');
const META = join(OUT, 'meta');
const MIGRATION = /^(\d{4})_.+\.sql$/;

const committed = readdirSync(OUT).filter(file => MIGRATION.test(file)).sort();
if (committed.length === 0) throw new Error(`No committed migration in ${OUT}`);
const numbers = committed.map(file => Number(MIGRATION.exec(file)[1]));
if (new Set(numbers).size !== numbers.length) throw new Error('Two committed migrations share a number');

// A generation against no snapshot writes every table into a scratch file and the snapshot we keep.
rmSync(META, { recursive: true, force: true });
execFileSync('pnpm', ['exec', 'drizzle-kit', 'generate', '--name', 'scratch-baseline'], { cwd: PACKAGE, stdio: 'inherit' });
const scratch = readdirSync(OUT).filter(file => file.endsWith('_scratch-baseline.sql'));
for (const file of scratch) rmSync(join(OUT, file));

const last = numbers.at(-1);
const snapshots = readdirSync(META).filter(file => file.endsWith('_snapshot.json'));
if (snapshots.length !== 1) throw new Error(`Expected one generated snapshot, found ${snapshots.length}`);
const lastTag = String(last).padStart(4, '0');
renameSync(join(META, snapshots[0]), join(META, `${lastTag}_snapshot.json`));

const generated = JSON.parse(readFileSync(join(META, '_journal.json'), 'utf8'));
const journal = {
  version: generated.version,
  dialect: generated.dialect,
  entries: committed.map((file, index) => ({
    idx: numbers[index],
    version: generated.entries[0].version,
    // The Host orders migrations by file name and never reads this; a fixed value keeps the file stable.
    when: 0,
    tag: file.replace(/\.sql$/, ''),
    breakpoints: true,
  })),
};
writeFileSync(join(META, '_journal.json'), `${JSON.stringify(journal, null, 2)}\n`);
console.log(`✓ Baseline at ${committed.at(-1)}: ${committed.length} migrations in the journal, snapshot ${lastTag}_snapshot.json.`);
