/**
 * The `br` pack's needs-validation list: every `needs-validation: <id>` marker in the pack's code
 * has an entry, and every entry is marked somewhere, so a reading a specialist must confirm is
 * never encoded silently.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BR_NEEDS_VALIDATION } from '../../../server/packs/br';

const PACK = join(__dirname, '../../../server/packs/br');
const MARKER = /needs-validation:\s*(br\.[a-z0-9.-]+)/g;

function files(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith('.ts') && !path.endsWith('needs-validation.ts') ? [path] : [];
  });
}

const markers = files(PACK).flatMap(path => [...readFileSync(path, 'utf8').matchAll(MARKER)].map(match => ({ id: match[1]!, file: relative(PACK, path) })));

describe('the br needs-validation list', () => {
  it('has an entry for every marker in the pack', () => {
    const ids = new Set(BR_NEEDS_VALIDATION.map(entry => entry.id));
    expect(markers.filter(marker => !ids.has(marker.id))).toEqual([]);
  });

  it('has no entry without a marker, no duplicate, and says what to confirm', () => {
    const marked = new Set(markers.map(marker => marker.id));
    expect(BR_NEEDS_VALIDATION.filter(entry => !marked.has(entry.id)).map(entry => entry.id)).toEqual([]);
    expect(new Set(BR_NEEDS_VALIDATION.map(entry => entry.id)).size).toBe(BR_NEEDS_VALIDATION.length);
    for (const entry of BR_NEEDS_VALIDATION) expect(entry.reading && entry.source && entry.confirm && entry.point).toBeTruthy();
  });
});
