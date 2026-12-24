import { describe, expect, it } from 'vitest';
import {
  type CatalogItem, type OfficialTable, NO_MAPPING, catalogItemSchema, catalogItemState, catalogOptions, itemLabel, mappingChoices, mappingOf, newItemInput,
  relabelInput, resolveLabel,
} from '../../app/kernel/catalog/types';

/**
 * The pure part of the catalog screens: the label a reader sees (the same order as the server), the
 * options of a kind, and the item form's state and route input.
 */
const translate = (key: string) => `t:${key}`;

const official: CatalogItem = {
  id: null, kind: 'people.education_level', code: '07', source: 'pack', labelKey: 'huvela.pack.br.catalog.education_level.level_07', labels: {},
  pack: 'br', tableVersion: '2018.1', mapping: null, activeFrom: null, activeUntil: null, version: null,
};
const own: CatalogItem = {
  ...official, id: 'item-1', code: 'mba', source: 'organization', labelKey: null, labels: { 'pt-br': 'MBA executivo', 'en': 'Executive MBA' },
  pack: null, tableVersion: null, mapping: { pack: 'br', code: '10', version: '2018.1' }, activeFrom: '2024-01-01', version: 2,
};

describe('labels', () => {
  it('resolve the reader\'s locale, the same language, the default locale, then any', () => {
    expect(resolveLabel(own.labels, 'en', 'pt-br')).toBe('Executive MBA');
    expect(resolveLabel(own.labels, 'pt-pt', 'en')).toBe('MBA executivo');
    expect(resolveLabel(own.labels, 'es', 'pt-br')).toBe('MBA executivo');
    expect(resolveLabel(own.labels, 'es', null)).toBe('Executive MBA');
    expect(resolveLabel({}, 'es', null)).toBeNull();
  });

  it('fall back to the system label, then the code', () => {
    expect(itemLabel(official, 'en', 'pt-br', translate)).toBe('t:huvela.pack.br.catalog.education_level.level_07');
    expect(itemLabel({ code: 'x', labels: {}, labelKey: null }, 'en', null, translate)).toBe('x');
    expect(catalogOptions({ items: [official, own], defaultLocale: 'pt-br' }, 'es', translate)).toEqual([
      { value: '07', label: 't:huvela.pack.br.catalog.education_level.level_07' },
      { value: 'mba', label: 'MBA executivo' },
    ]);
  });
});

describe('the item form', () => {
  it('starts from an item and becomes route input', () => {
    const state = catalogItemState(own);
    expect(state).toEqual({ code: 'mba', labels: { 'pt-br': 'MBA executivo', 'en': 'Executive MBA', 'es': '' }, activeFrom: '', mapping: 'br:10' });
    expect(relabelInput(state)).toEqual({ labels: { 'pt-br': 'MBA executivo', 'en': 'Executive MBA' } });
    const fresh = { ...catalogItemState(null), code: ' bootcamp ', labels: { 'pt-br': ' Bootcamp ', 'en': '', 'es': '' } };
    expect(fresh.mapping).toBe(NO_MAPPING);
    expect(newItemInput('people.education_level', fresh)).toEqual({ kind: 'people.education_level', code: 'bootcamp', labels: { 'pt-br': 'Bootcamp' }, activeFrom: null, mapping: null });
    expect(mappingOf('br:07')).toEqual({ pack: 'br', code: '07' });
  });

  it('needs a code and one label', () => {
    expect(catalogItemSchema.safeParse({ ...catalogItemState(null), code: 'x' }).success).toBe(false);
    expect(catalogItemSchema.safeParse({ ...catalogItemState(null), code: 'x', labels: { 'pt-br': '', 'en': 'X', 'es': '' } }).success).toBe(true);
  });

  it('offers the Official Items of the tables found as mapping choices', () => {
    const table: OfficialTable = { pack: 'br', packLabelKey: 'pack', status: 'found', version: '2018.1', coverageUntil: null, mappingRequired: true, items: [official] };
    const stale: OfficialTable = { ...table, pack: 'generic', status: 'stale_dataset', items: [] };
    expect(mappingChoices([table, stale], translate)).toEqual([{ value: 'br:07', label: 't:pack · 07 · t:huvela.pack.br.catalog.education_level.level_07' }]);
  });
});
