/**
 * Company Values through the entry points callers use: the Catalog kind `org.company_value` the
 * `org` area declares, added, renamed and retired with the Catalog's commands;
 * `companyValueReference`, which a module citing a value calls before it stores a new reference;
 * the Settings row with the Catalog's Permission; and the demo share.
 */
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../../huvela.app';
import { companyValue, companyValueReference } from '../../../server/areas/org';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { loadDemo } from '../../../server/demo/runner';
import {
  addCatalogItem, catalogItems, catalogKindDetail, catalogKindList, deactivateCatalogItem, relabelCatalogItem,
} from '../../../server/kernel/catalog';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent } from '../../support';

registerDefaults('org', orgDefaults);

const day = (text: string) => LocalDate.parse(text);
const KIND = 'org.company_value';

describe('the Company Value kind', () => {
  it('is the Catalog kind org.company_value, with no starter values and no official table', async () => {
    const t = await createTestContext();
    await ensureDefaults(t.ctx);
    expect(companyValue.key).toBe(KIND);
    const listed = (await catalogKindList(t.ctx, {})).kinds.find(kind => kind.key === KIND);
    expect(listed).toMatchObject({
      labelKey: 'huvela.org.structure.company_values.kind',
      descriptionKey: 'huvela.org.structure.company_values.description',
      official: false,
      organizationItems: 0,
    });
    expect((await catalogKindDetail(t.ctx, { kind: KIND })).tables).toEqual([]);
  });

  it('adds, renames and retires a value, keeping it readable on earlier dates', async () => {
    const t = await createTestContext();
    const added = await expectAuditEvent(t, {
      action: 'catalog.item.added',
      changed: [{ field: 'catalog_item.code', to: 'together' }],
    }, () => addCatalogItem(t.ctx, { kind: KIND, code: 'together', labels: { 'pt-br': 'Fazer juntos' }, activeFrom: day('2024-01-01') }));
    const renamed = await expectAuditEvent(t, { action: 'catalog.item.relabeled' }, () =>
      relabelCatalogItem(t.ctx, { id: added.id!, labels: { 'pt-br': 'Fazemos juntos', 'en': 'We do it together' } }, { expectedVersion: 1 }));
    expect(renamed).toMatchObject({ labels: { 'pt-br': 'Fazemos juntos', 'en': 'We do it together' }, version: 2 });
    await expectAuditEvent(t, { action: 'catalog.item.deactivated' }, () =>
      deactivateCatalogItem(t.ctx, { id: added.id!, from: day('2026-11-01') }, { expectedVersion: 2 }));
    const codesOn = async (on: string) => (await catalogItems(t.ctx, { kind: KIND, on: day(on) })).items.map(item => item.code);
    expect(await codesOn('2026-10-31')).toEqual(['together']);
    expect(await codesOn('2026-11-14')).toEqual([]);
  });
});

describe('a new reference to a Company Value', () => {
  it('returns the code and the label shown now, which the citing record keeps after a rename', async () => {
    const t = await createTestContext();
    const value = await addCatalogItem(t.ctx, { kind: KIND, code: 'safety', labels: { 'pt-br': 'Segurança em primeiro lugar' } });
    const reference = await companyValueReference(t.ctx, { code: ' safety ' });
    expect(reference).toEqual({ code: 'safety', labels: { 'pt-br': 'Segurança em primeiro lugar' }, labelKey: null });
    await relabelCatalogItem(t.ctx, { id: value.id!, labels: { 'pt-br': 'Segurança sempre' } });
    expect(reference.labels).toEqual({ 'pt-br': 'Segurança em primeiro lugar' });
    expect(await companyValueReference(t.ctx, { code: 'safety' })).toMatchObject({ labels: { 'pt-br': 'Segurança sempre' } });
  });

  it('is refused for a retired value, a value that has not started and a code that is no value', async () => {
    const t = await createTestContext();
    const retired = await addCatalogItem(t.ctx, { kind: KIND, code: 'excellence', labels: { 'pt-br': 'Excelência operacional' }, activeFrom: day('2020-01-01') });
    await deactivateCatalogItem(t.ctx, { id: retired.id!, from: day('2025-11-14') });
    await expect(companyValueReference(t.ctx, { code: 'excellence' })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      i18nKey: 'huvela.org.structure.errors.company_value_retired',
      params: { code: 'excellence', date: '2025-11-14' },
      details: { rule: 'company_value_retired', issues: [{ path: ['companyValue'] }] },
    });
    await addCatalogItem(t.ctx, { kind: KIND, code: 'learning', labels: { 'pt-br': 'Aprender sempre' }, activeFrom: day('2027-01-01') });
    await expect(companyValueReference(t.ctx, { code: 'learning' })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      details: { rule: 'company_value_not_started' },
      params: { date: '2027-01-01' },
    });
    await expect(companyValueReference(t.ctx, { code: 'nothing' })).rejects.toMatchObject({
      code: 'not_found',
      i18nKey: 'huvela.org.structure.errors.unknown_company_value',
    });
  });

  it('never reads another Organization\'s values', async () => {
    const t = await createTestContext();
    await addCatalogItem(t.ctx, { kind: KIND, code: 'safety', labels: { 'pt-br': 'Segurança em primeiro lugar' } });
    const other = await t.otherOrganization();
    await expect(companyValueReference(other.ctx, { code: 'safety' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the Settings row', () => {
  it('opens the kind\'s Catalog page with the Catalog\'s Permission', () => {
    const settings = huvelaApp.nav.find(section => section.id === 'settings')?.items ?? [];
    expect(settings.flatMap(item => item.children ?? [item]).find(item => item.id === 'huvela-org-company-values')).toMatchObject({
      to: '/huvela/settings/catalogs/org.company_value',
      permission: 'huvela.catalog.view',
    });
  });
});

describe('the demo', () => {
  it('holds the story\'s four values and one retired a year ago', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'country', demo: null }, { module: 'org', demo: orgDemo }] });
    const detail = await catalogKindDetail(t.ctx, { kind: KIND });
    expect(detail.items.map(item => [item.code, item.labels['pt-br'], item.active])).toEqual([
      ['aprender', 'Aprender sempre', true],
      ['excelencia', 'Excelência operacional', false],
      ['juntos', 'Fazer juntos', true],
      ['resultado', 'Dono do resultado', true],
      ['seguranca', 'Segurança em primeiro lugar', true],
    ]);
    await expect(companyValueReference(t.ctx, { code: 'excelencia' })).rejects.toMatchObject({ details: { rule: 'company_value_retired' } });
  });
});
