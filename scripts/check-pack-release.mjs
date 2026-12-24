#!/usr/bin/env node
/**
 * A changed Country Pack raises its release (ADR 0176, ADR 0005). A calculation pins the pack's
 * `release` and the dataset versions it used, so a pack whose code changed under the same release
 * breaks the promise of every pin. For each pack folder with a changed file in the range
 * `<base>..<head>`, the `release` in its `pack.ts` must differ from the one at `<base>` and be
 * greater in `YYYY.M.N` order.
 *
 *   node scripts/check-pack-release.mjs <base> <head> [--warn]
 *
 * CI runs it on every push to `main` over the pushed range (a missed raise fails the run) and on
 * pull requests with `--warn`: a branch never edits a release, so there a changed pack only
 * reminds whoever lands it to raise the release once. Test files beside the pack's code
 * (`*.test.ts`) and Markdown are neither code nor datasets and do not count as a change.
 * An all-zero `<base>` (a new branch) compares against the first parent of `<head>`.
 */
import { execFileSync } from 'node:child_process';

const PACKS = 'packages/huvela/server/packs/';
const RELEASE = /^\s*release:\s*'([^']*)'/m;
const FORMAT = /^(\d{4})\.(\d{1,2})\.(\d+)$/;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function revisionExists(revision) {
  try {
    git('rev-parse', '--verify', '--quiet', `${revision}^{commit}`);
    return true;
  }
  catch {
    return false;
  }
}

/** The `release` written in a pack's `pack.ts` at a revision: `null` when the file does not exist there. */
function releaseAt(revision, pack) {
  let source;
  try {
    source = git('show', `${revision}:${PACKS}${pack}/pack.ts`);
  }
  catch {
    return null;
  }
  return RELEASE.exec(source)?.[1] ?? '';
}

function parts(release) {
  const match = FORMAT.exec(release);
  return match ? match.slice(1).map(Number) : null;
}

function greater(after, before) {
  for (let index = 0; index < after.length; index++) {
    if (after[index] !== before[index]) return after[index] > before[index];
  }
  return false;
}

function countsAsChange(path) {
  return !path.endsWith('.test.ts') && !path.endsWith('.md');
}

/** The packs whose code or datasets changed in the range, each with the files that changed. */
function changedPacks(base, head) {
  const packs = new Map();
  const paths = git('diff', '--name-only', '--no-renames', base, head, '--', PACKS).split('\n').filter(Boolean);
  for (const path of paths) {
    const [pack, ...rest] = path.slice(PACKS.length).split('/');
    if (!pack || rest.length === 0 || !countsAsChange(path)) continue;
    packs.set(pack, [...(packs.get(pack) ?? []), path]);
  }
  return packs;
}

/** One problem per changed pack whose release was not raised; an empty list when the range is fine. */
function problemsOf(base, head) {
  const problems = [];
  for (const [pack, files] of changedPacks(base, head)) {
    const after = releaseAt(head, pack);
    if (after === null) continue; // the pack was removed
    const before = releaseAt(base, pack);
    const changed = `${files.length} changed file(s), first ${files[0]}`;
    if (parts(after) === null) {
      problems.push(`pack ${pack}: release '${after}' is not of the form YYYY.M.N (${changed}).`);
    }
    else if (before === null) {
      continue; // a new pack starts at any well-formed release
    }
    else if (after === before) {
      problems.push(`pack ${pack}: its code or datasets changed and its release is still ${before} (${changed}).`);
    }
    else if (parts(before) !== null && !greater(parts(after), parts(before))) {
      problems.push(`pack ${pack}: release ${after} is not greater than ${before} (${changed}).`);
    }
  }
  return problems;
}

const args = process.argv.slice(2);
const warnOnly = args.includes('--warn');
const [baseArgument, head = 'HEAD'] = args.filter(argument => argument !== '--warn');

if (!baseArgument) {
  console.error('Usage: node scripts/check-pack-release.mjs <base> <head> [--warn]');
  process.exit(2);
}
if (!revisionExists(head)) {
  console.error(`✗ Unknown revision ${head}.`);
  process.exit(2);
}
let base = /^0+$/.test(baseArgument) ? `${head}^` : baseArgument;
if (!revisionExists(base)) {
  console.error(`✗ Unknown revision ${base}: fetch the full history (actions/checkout with fetch-depth: 0).`);
  process.exit(2);
}
base = git('merge-base', base, head).trim();

const problems = problemsOf(base, head);
if (problems.length === 0) {
  console.log(`✓ Every Country Pack changed in ${base.slice(0, 12)}..${head} raised its release.`);
  process.exit(0);
}
if (warnOnly) {
  for (const problem of problems) {
    console.log(`::warning title=Pack release::${problem} Whoever lands this on main raises the release once.`);
  }
  process.exit(0);
}
for (const problem of problems) console.error(`✗ ${problem}`);
console.error('A landing that changes a Country Pack raises its `release` in pack.ts once, to the next YYYY.M.N (CONTRIBUTING.md).');
process.exit(1);
