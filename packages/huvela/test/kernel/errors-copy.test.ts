import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HuvelaError, ERROR_CODES } from '../../server/kernel/errors';

function copy(locale: string): Record<string, unknown> {
  const file = fileURLToPath(new URL(`../../i18n/locales/${locale}/common.json`, import.meta.url));
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
}

function lookup(tree: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
}

describe('error copy', () => {
  it.each(['pt-br', 'en', 'es'])('exists for every error code in %s', (locale) => {
    const tree = copy(locale);
    for (const code of ERROR_CODES) {
      const text = lookup(tree, new HuvelaError(code).i18nKey);
      expect(typeof text, `${locale} ${code}`).toBe('string');
      expect(String(text).length, `${locale} ${code}`).toBeGreaterThan(0);
    }
  });
});
