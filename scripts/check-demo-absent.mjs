#!/usr/bin/env node
/**
 * The demo story and its runner are absent from the production server bundle: run after `pnpm
 * build`. It looks through every file of the built server for strings only the story, the runner
 * and the development middleware contain, and fails if one is there. It also fails when it cannot
 * find strings production code must contain, so an empty or moved bundle never passes.
 *
 *   node scripts/check-demo-absent.mjs [apps/standalone/.output/server]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'apps/standalone/.output/server';

/** Story, loader, boot plugin and route markers; the shared seed-authority check is not the loader. */
const FORBIDDEN = [
  'Grupo Taruvel', 'The demo story requires an enabled demo installation', 'castPeoplePort',
  'Demonstration installation is on: fictional data', '/api/huvela/ui/access/personas',
];
/** Production code that must be in the bundle: the defaults runner and the health query. */
const REQUIRED = ['seeding.ensureDefaults', 'http.health'];

if (!existsSync(root)) {
  console.error(`✗ No built server at ${root}: run \`pnpm build\` first.`);
  process.exit(1);
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(?:[cm]?js|json|map)$/.test(name)) yield path;
  }
}

const found = new Map(FORBIDDEN.concat(REQUIRED).map(text => [text, []]));
for (const path of files(root)) {
  const content = readFileSync(path, 'utf8');
  for (const [text, where] of found) if (content.includes(text)) where.push(path);
}

let failed = false;
for (const text of FORBIDDEN) {
  const where = found.get(text);
  if (where.length > 0) {
    failed = true;
    console.error(`✗ "${text}" is in the production server bundle: ${where.join(', ')}`);
  }
}
for (const text of REQUIRED) {
  if (found.get(text).length === 0) {
    failed = true;
    console.error(`✗ "${text}" is missing from ${root}: is this the production server bundle?`);
  }
}
if (failed) process.exit(1);
console.log(`✓ The demo story and runner are absent from ${root}.`);
