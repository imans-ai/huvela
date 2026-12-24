/**
 * Core code never tests the country (ADR 0005): it asks the pack serving the country through a
 * port. This CI check refuses, in every source file outside `server/packs/`, a comparison against a
 * country code (`country === 'BR'`, `case 'PT':`, `.includes('BR')`) or against a pack's code
 * (`pack.code === 'br'`). The demo story (fictional data, development only) and tests are exempt.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const LAYER = fileURLToPath(new URL('../../../', import.meta.url));
const SCANNED = ['server', 'app', 'manifest'];
const EXEMPT = ['server/packs/', 'server/demo/'];
const SOURCE = /\.(?:[cm]?ts|vue)$/;

const packCodes = readdirSync(join(LAYER, 'server/packs'), { withFileTypes: true })
  .filter(entry => entry.isDirectory() && entry.name !== 'generic')
  .map(entry => entry.name);

const QUOTED = (code: string) => `['"\`](${code})['"\`]`;
const OPERAND = QUOTED(`[A-Z]{2}|${packCodes.join('|')}`);
const PATTERNS = [
  new RegExp(`[!=]==?\\s*${OPERAND}`, 'g'),
  new RegExp(`${OPERAND}\\s*[!=]==?`, 'g'),
  new RegExp(`\\bcase\\s+${OPERAND}\\s*:`, 'g'),
  new RegExp(`\\.includes\\(\\s*${OPERAND}\\s*\\)`, 'g'),
];

/** Region codes the runtime knows (ISO 3166-1 alpha-2), so `era === 'BC'` is not taken for a country. */
const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const isCountryOrPack = (code: string) => packCodes.includes(code) || regions.of(code) !== undefined;

/** The lines of a source text that test a country or a pack. */
function countryTests(text: string): string[] {
  return text.split('\n').filter(line => PATTERNS.some(pattern => [...line.matchAll(pattern)].some(match => isCountryOrPack(match[1]!))));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return SOURCE.test(entry.name) ? [path] : [];
  });
}

describe('country tests outside packs', () => {
  it('finds a comparison against a country or a pack code, and leaves other code alone', () => {
    expect(countryTests('if (entity.country === \'BR\') return;')).toHaveLength(1);
    expect(countryTests('if ("PT" !== legalEntity.country) {')).toHaveLength(1);
    expect(countryTests('  case \'BR\':')).toHaveLength(1);
    expect(countryTests('const local = countries.includes(`BR`);')).toHaveLength(1);
    expect(countryTests('if (packFor(entity).code === \'br\') {')).toHaveLength(1);
    expect(countryTests([
      'if (capability(entity, port, on).level === \'unsupported\') return;',
      'const brazil = { country: \'BR\' };',
      'if (event.method === \'GET\') {',
      'if (pack.code === GENERIC_PACK) {',
      'const year = parts.era === \'BC\' ? 1 - year : year;',
    ].join('\n'))).toEqual([]);
  });

  it('are nowhere in the layer outside server/packs', () => {
    const found = SCANNED.flatMap(folder => sourceFiles(join(LAYER, folder)))
      .map(path => relative(LAYER, path).split('\\').join('/'))
      .filter(path => !EXEMPT.some(prefix => path.startsWith(prefix)))
      .flatMap(path => countryTests(readFileSync(join(LAYER, path), 'utf8')).map(line => `${path}: ${line.trim()}`));
    expect(found, 'ask the pack through a port (server/kernel/country) instead of testing the country').toEqual([]);
  });
});
