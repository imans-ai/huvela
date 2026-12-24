import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LOCALES = ['pt-br', 'en', 'es'];

function leaf(locale: string, file: string, path: string): string {
  let node: unknown = JSON.parse(readFileSync(new URL(`../../i18n/locales/${locale}/${file}.json`, import.meta.url), 'utf8'));
  for (const part of path.split('.')) node = (node as Record<string, unknown>)[part];
  return node as string;
}

/** Counted copy: one message with a singular and a plural form, chosen by `count`. */
const COUNTED: [string, string][] = [
  ['import', 'huvela.import.counts.warnings'],
  ['import', 'huvela.import.list.count_rows'],
  ['import', 'huvela.import.list.count_create'],
  ['import', 'huvela.import.list.count_update'],
  ['import', 'huvela.import.list.count_errors'],
  ['import', 'huvela.import.mapping.file_summary'],
  ['import', 'huvela.import.run.commit_confirm.created'],
  ['import', 'huvela.import.run.revert_confirm.description'],
  ['questionnaire', 'huvela.questionnaire.answer.missing'],
  ['access', 'huvela.access.profiles.capability_count'],
  ['access', 'huvela.access.grants.legal_entity_count'],
  ['approvals', 'huvela.approvals.quorum.n'],
  ['org-structure', 'huvela.org.structure.errors.unit_in_use'],
  ['payroll-run', 'huvela.payroll.inputs.outside_access'],
];

describe('counted copy', () => {
  it.each(LOCALES.flatMap(locale => COUNTED.map(([file, path]) => [locale, file, path] as const)))('%s %s %s has a singular and a plural form', (locale, file, path) => {
    const message = leaf(locale, file, path);
    const forms = message.split('|').map(form => form.trim());
    expect(forms).toHaveLength(2);
    expect(forms.every(Boolean)).toBe(true);
  });
});
