/**
 * Built-in names are labels, never codes: every default Access Profile, demo persona and demo
 * route stage has copy in all three locales, a route rule shows a profile by its label, and a case
 * fact reads as words.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILE_KEYS, profileKeyLabel } from '../../app/kernel/access/forms';
import { factName, factValue, ruleText } from '../../app/kernel/approvals/forms';
import { PERSONAS, UNLINKED_PERSONAS } from '../../server/demo/domain/story';
import { DEFAULT_PROFILES } from '../../server/kernel/access/domain/profiles';

const LOCALES = ['pt-br', 'en', 'es'];

function copy(locale: string): Record<string, unknown> {
  const folder = fileURLToPath(new URL(`../../i18n/locales/${locale}/`, import.meta.url));
  const tree: Record<string, unknown> = {};
  for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) {
    const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(from)) {
        const held = into[key];
        if (value && typeof value === 'object' && held && typeof held === 'object') merge(held as Record<string, unknown>, value as Record<string, unknown>);
        else into[key] = value;
      }
    };
    merge(tree, JSON.parse(readFileSync(`${folder}${file}`, 'utf8')) as Record<string, unknown>);
  }
  return tree;
}

function lookup(tree: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
}

describe('built-in names', () => {
  it('lists the default profiles the server inserts', () => {
    expect([...DEFAULT_PROFILE_KEYS].sort()).toEqual(DEFAULT_PROFILES.map(profile => profile.key).sort());
  });

  it.each(LOCALES)('have labels in %s', (locale) => {
    const tree = copy(locale);
    const keys = [
      'huvela.demo.installation',
      ...DEFAULT_PROFILE_KEYS.map(key => `huvela.access.profiles.defaults.${key}`),
      ...[...PERSONAS, ...UNLINKED_PERSONAS].map(key => `huvela.access.personas.keys.${key}`),
      'huvela.approvals.demo.stages.manager',
      'huvela.approvals.demo.stages.hr',
      'huvela.approvals.facts.amount',
      'huvela.approvals.facts.category',
      'huvela.approvals.fact_values.yes',
      'huvela.approvals.fact_values.no',
    ];
    for (const key of keys) expect(typeof lookup(tree, key), `${locale} ${key}`).toBe('string');
  });

  it('shows a route rule\'s profile by its label', () => {
    const tree = copy('pt-br');
    const t = (key: string, params?: Record<string, unknown>) => String(lookup(tree, key)).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''));
    const names = { profile: (key: string) => profileKeyLabel(key, t) };
    expect(ruleText({ kind: 'profile_holders', profile: 'hr_generalist' }, t, names)).toBe('Titulares do perfil Generalista de RH');
    expect(profileKeyLabel('custom_profile', t)).toBe('custom_profile');
  });

  it('reads case facts as words', () => {
    const tree = copy('pt-br');
    const t = (key: string) => String(lookup(tree, key));
    const has = (key: string) => typeof lookup(tree, key) === 'string';
    expect(factName('amount', t, has)).toBe('Valor');
    expect(factName('weekly_hours', t, has)).toBe('Weekly hours');
    expect(factValue('safety_equipment', t, has)).toBe('Equipamento de segurança');
    expect(factValue('night_shift', t, has)).toBe('Night shift');
    expect(factValue(true, t, has)).toBe('Sim');
    expect(factValue(null, t, has)).toBe('—');
    expect(factValue(2400, t, has)).toBe('2400');
  });
});
