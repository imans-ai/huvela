/**
 * Every copy key the `br` pack's people and org parts hand to a screen (schemes, fields, relations,
 * declarations, categories, contract types, Job attributes, dataset names, capability notes and
 * refusals) has text in all three locales.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../server/kernel/time';
import { brLayoutDataset, brObligationFilings } from '../../../server/packs/br/obligations';
import { brCbo, brOrgAttributes } from '../../../server/packs/br/org';
import { brIdentityDatasets, brPeopleIdentity, brPeopleRelationship, brRelationshipDatasets } from '../../../server/packs/br/people';

function copy(locale: string): Record<string, unknown> {
  const folder = fileURLToPath(new URL(`../../../i18n/locales/${locale}/`, import.meta.url));
  const tree: Record<string, unknown> = {};
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(from)) {
      const held = into[key];
      if (value && typeof value === 'object' && held && typeof held === 'object') merge(held as Record<string, unknown>, value as Record<string, unknown>);
      else into[key] = value;
    }
  };
  for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) merge(tree, JSON.parse(readFileSync(`${folder}${file}`, 'utf8')) as Record<string, unknown>);
  return tree;
}

const lookup = (tree: Record<string, unknown>, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);

const identity = brPeopleIdentity.implementation;
const relationship = brPeopleRelationship.implementation;
const ERRORS = ['invalid', 'unknown', 'cbo_unknown', 'cbo_stale', 'cbo_not_in_force'].map(reason => `huvela.pack.br.org.errors.${reason}`);
const PACK_DATA_ERRORS = ['field_unknown', 'birthMunicipality_invalid', 'cep_invalid', 'municipality_invalid', 'uf_invalid'].map(reason => `huvela.pack.br.people.errors.${reason}`);

const keys = [
  ...identity.schemes.map(scheme => scheme.labelKey),
  ...identity.packData.flatMap(schema => schema.fields.map(field => field.labelKey)),
  ...identity.dependantRelations.map(relation => relation.labelKey),
  ...identity.declarationFields.flatMap(field => [field.labelKey, ...field.codes.map(code => code.labelKey)]),
  ...relationship.categories.map(category => category.labelKey),
  ...relationship.contractTypes.map(rule => rule.labelKey),
  ...brOrgAttributes.implementation.jobSchema(LocalDate.parse('2026-11-14')).fields.map(field => field.labelKey),
  ...[...brIdentityDatasets, ...brRelationshipDatasets, brCbo].map(dataset => dataset.labelKey),
  ...brCbo.dataset.versions.flatMap(version => (version.incomplete ? [version.incomplete] : [])),
  ...[brPeopleIdentity, brPeopleRelationship, brOrgAttributes].flatMap(implementation => implementation.coverage.notes),
  brObligationFilings.port.labelKey,
  ...brObligationFilings.coverage.notes,
  brLayoutDataset.labelKey,
  ...brLayoutDataset.dataset.versions.flatMap(version => version.incomplete ? [version.incomplete] : []),
  ...ERRORS,
  ...PACK_DATA_ERRORS,
];

describe('the br pack\'s copy', () => {
  it.each(['pt-br', 'en', 'es'])('exists for every key in %s', (locale) => {
    const tree = copy(locale);
    expect(keys.filter(key => typeof lookup(tree, key) !== 'string')).toEqual([]);
  });
});
