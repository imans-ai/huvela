import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// Use the compiler resolved by Nuxt i18n, without starting Nuxt. A single bad
// message can reject the initial load and leave even unrelated Home keys missing.
const require = createRequire(import.meta.url);
const { baseCompile } = createRequire(require.resolve('@nuxtjs/i18n'))('@intlify/message-compiler') as {
  baseCompile: (message: string, options: { onError: (error: Error) => void }) => unknown;
};

function leaves(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]];
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node).flatMap(([key, value]) => leaves(value, path ? `${path}.${key}` : key));
}

describe.each(['pt-br', 'en', 'es'])('%s initial locale messages', (locale) => {
  const dir = new URL(`../../i18n/locales/${locale}/`, import.meta.url);
  const files = readdirSync(dir).filter(file => file.endsWith('.json'));

  it('compiles every message', () => {
    const errors: string[] = [];
    for (const file of files) {
      const messages = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as unknown;
      for (const [key, message] of leaves(messages)) {
        baseCompile(message, { onError: error => errors.push(`${file}: ${key}: ${error.message}`) });
      }
    }
    expect(errors).toEqual([]);
  });

  it('provides the Home welcome, demo and Home-card copy', () => {
    const keys = new Set(files.flatMap(file => leaves(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).map(([key]) => key)));
    for (const key of [
      'huvela.nav.home.welcome.title', 'huvela.nav.home.welcome.greeting', 'huvela.nav.home.welcome.demo_notice',
      'huvela.access.home.personas.title', 'huvela.agenda.home.title',
    ]) expect(keys).toContain(key);
  });
});
