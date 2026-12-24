#!/usr/bin/env node
/**
 * UI copy parity: every locale ships the same module and pack files with the same keys.
 * No locale is "the source" — a key missing anywhere fails, whichever locale
 * it was written in first.
 *
 *   node scripts/i18n-parity.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LOCALES_DIR = 'packages/huvela/i18n/locales';
/** The UI locales of the Manifest (`huvela.app.ts`): every module and pack file ships in each. */
const REQUIRED_LOCALES = ['pt-br', 'en', 'es'];
const locales = readdirSync(LOCALES_DIR, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();

function leafKeys(node, prefix = '', out = []) {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') leafKeys(value, path, out);
    else out.push(path);
  }
  return out;
}

/** `<area file>:<dotted key>` for everything one locale ships. */
const keysOf = locale => new Set(
  readdirSync(join(LOCALES_DIR, locale)).filter(file => file.endsWith('.json')).flatMap(file =>
    leafKeys(JSON.parse(readFileSync(join(LOCALES_DIR, locale, file), 'utf8'))).map(key => `${file}:${key}`)),
);

const byLocale = new Map(locales.map(locale => [locale, keysOf(locale)]));
const union = new Set([...byLocale.values()].flatMap(keys => [...keys]));

let failed = false;

// Every UI locale is there, and ships the same files: an empty file in one locale has no keys to miss.
for (const locale of REQUIRED_LOCALES.filter(code => !locales.includes(code))) {
  failed = true;
  console.error(`✗ ${locale}: no locale folder in ${LOCALES_DIR}`);
}
const filesOf = locale => new Set(readdirSync(join(LOCALES_DIR, locale)).filter(file => file.endsWith('.json')));
const allFiles = new Set(locales.flatMap(locale => [...filesOf(locale)]));
for (const locale of locales) {
  const files = filesOf(locale);
  for (const file of [...allFiles].filter(name => !files.has(name)).sort()) {
    failed = true;
    console.error(`✗ ${locale}: missing file ${file}`);
  }
}

for (const [locale, keys] of byLocale) {
  const missing = [...union].filter(key => !keys.has(key)).sort();
  if (missing.length) {
    failed = true;
    console.error(`✗ ${locale}: ${missing.length} missing key(s)`);
    for (const key of missing) console.error(`    ${key}`);
  }
  else {
    console.log(`✓ ${locale}: all ${union.size} keys present`);
  }
}
process.exit(failed ? 1 : 0);
