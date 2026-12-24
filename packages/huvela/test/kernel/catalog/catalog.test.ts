/**
 * The catalog module through its entry point: Official Items read from the packs' tables on a date
 * beside the Organization Items, the commands (success, typed errors, audit events, a version
 * conflict), the rule that an official code is never reused and that a required mapping is
 * enforced, starter items as reference defaults, the demo seed and the routes' access cases.
 */
import { describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import {
  addCatalogItem, catalogItems, catalogKindDetail, catalogKindList, catalogStarterItems, deactivateCatalogItem, defineCatalogKind,
  educationLevel, mapCatalogItem, registerCatalogKind, relabelCatalogItem, resolveCatalogItem,
} from '../../../server/kernel/catalog';
import { demo } from '../../../server/kernel/catalog/demo';
import { registerDataset } from '../../../server/kernel/country';
import { contentHash, defineStatutoryDataset } from '../../../server/kernel/country/ports';
import { defineDefaults, ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { br } from '../../../server/packs/br';
import itemsRoute from '../../../server/api/huvela/ui/catalog/items.get';
import addItemRoute from '../../../server/api/huvela/ui/catalog/items.post';
import relabelRoute from '../../../server/api/huvela/ui/catalog/items/[id].patch';
import deactivateRoute from '../../../server/api/huvela/ui/catalog/items/[id]/deactivate.post';
import mappingRoute from '../../../server/api/huvela/ui/catalog/items/[id]/mapping.put';
import kindsRoute from '../../../server/api/huvela/ui/catalog/kinds.get';
import kindRoute from '../../../server/api/huvela/ui/catalog/kinds/[kind].get';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const KIND = educationLevel.key;
const ROOT = fictionalCnpjRoot('catalog-test:alpha');
const labels = (text: string) => ({ 'pt-br': text, 'en': text });

/** A Brazilian Legal Entity (eSocial table, mapping required) and a Portuguese one (generic table). */
async function arrange(t: TestContext) {
  const brazil = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Catálogos Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const lisbon = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: '500000000', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  return { brazil, lisbon };
}

describe('the items of a kind', () => {
  it('reads the Official Items of the pack serving a Legal Entity, with the table version', async () => {
    const t = await createTestContext();
    const { brazil, lisbon } = await arrange(t);
    const br = await catalogItems(t.ctx, { kind: KIND, on: ON, legalEntityId: brazil.id });
    expect(br.kind).toEqual({ key: KIND, labelKey: 'huvela.catalog.kinds.education_level', descriptionKey: null, example: true, official: true });
    expect(br.items.map(item => item.code)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']);
    expect(br.items[6]).toMatchObject({ id: null, source: 'pack', pack: 'br', tableVersion: '2018.1', labelKey: 'huvela.pack.br.catalog.education_level.level_07' });
    const pt = await catalogItems(t.ctx, { kind: KIND, on: ON, legalEntityId: lisbon.id });
    expect(pt.items.map(item => `${item.pack}:${item.code}`)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8'].map(code => `generic:${code}`));
    const all = await catalogItems(t.ctx, { kind: KIND, on: ON });
    expect(all.items).toHaveLength(21);
    expect(all.defaultLocale).toBe('pt-br');
  });

  it('answers a typed not_found for a kind nobody declared', async () => {
    const t = await createTestContext();
    await expect(catalogItems(t.ctx, { kind: 'people.nothing' })).rejects.toMatchObject({ code: 'not_found', i18nKey: 'huvela.catalog.errors.unknown_kind' });
  });
});

describe('Organization Items', () => {
  it('adds an item with its labels and records who did it', async () => {
    const t = await createTestContext();
    await arrange(t);
    const item = await expectAuditEvent(t, {
      action: 'catalog.item.added',
      subject: { kind: 'catalog_item' },
      changed: [{ field: 'catalog_item.code', to: 'bootcamp' }],
    }, () => addCatalogItem(t.ctx, { kind: KIND, code: 'bootcamp', labels: { 'pt-BR': ' Bootcamp ', 'en': 'Bootcamp' }, activeFrom: day('2026-01-01') }));
    expect(item).toMatchObject({ source: 'organization', code: 'bootcamp', labels: { 'pt-br': 'Bootcamp', 'en': 'Bootcamp' }, mapping: null, version: 1, activeFrom: '2026-01-01' });
    expect((await catalogKindList(t.ctx, {})).kinds.find(kind => kind.key === KIND)).toMatchObject({ organizationItems: 1 });
  });

  it('never takes an official code of the kind, in any pack in use, and refuses a malformed or taken code', async () => {
    const t = await createTestContext();
    await arrange(t);
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: '07', labels: labels('Técnico') })).rejects.toMatchObject({
      code: 'domain_rule_violated', i18nKey: 'huvela.catalog.errors.official_code', details: { issues: [{ path: ['code'] }] },
    });
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: '8', labels: labels('Doutorado') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'official_code' } });
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: 'Curso Técnico', labels: labels('Técnico') })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'invalid_code' } });
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', labels: {} })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'label_required' } });
    await addCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', labels: labels('Técnico') });
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', labels: labels('Outro') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'code_taken' } });
  });

  it('maps to an Official Item with the table version, checked against the table', async () => {
    const t = await createTestContext();
    await arrange(t);
    const item = await addCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', labels: labels('Técnico'), mapping: { pack: 'br', code: '07' } });
    expect(item.mapping).toEqual({ pack: 'br', code: '07', version: '2018.1' });
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: 'mba', labels: labels('MBA'), mapping: { pack: 'br', code: '99' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_official_code' } });
    await expect(addCatalogItem(t.ctx, { kind: KIND, code: 'mba', labels: labels('MBA'), mapping: { pack: 'xx', code: '10' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_pack' } });
    const unmapped = await expectAuditEvent(t, { action: 'catalog.item.unmapped' }, () => mapCatalogItem(t.ctx, { id: item.id!, mapping: null }, { expectedVersion: 1 }));
    expect(unmapped).toMatchObject({ mapping: null, version: 2 });
    const remapped = await expectAuditEvent(t, { action: 'catalog.item.mapped' }, () => mapCatalogItem(t.ctx, { id: item.id!, mapping: { pack: 'br', code: '06' } }));
    expect(remapped.mapping).toEqual({ pack: 'br', code: '06', version: '2018.1' });
  });

  it('enforces a required mapping where the pack says so', async () => {
    const t = await createTestContext();
    const { brazil, lisbon } = await arrange(t);
    const bootcamp = await addCatalogItem(t.ctx, { kind: KIND, code: 'bootcamp', labels: labels('Bootcamp'), activeFrom: day('2026-01-01') });
    await addCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', labels: labels('Técnico'), activeFrom: day('2026-01-01'), mapping: { pack: 'br', code: '07' } });
    const offeredBr = await catalogItems(t.ctx, { kind: KIND, on: ON, legalEntityId: brazil.id });
    expect(offeredBr.items.filter(item => item.source === 'organization').map(item => item.code)).toEqual(['tecnico']);
    const offeredPt = await catalogItems(t.ctx, { kind: KIND, on: ON, legalEntityId: lisbon.id });
    expect(offeredPt.items.filter(item => item.source === 'organization').map(item => item.code)).toEqual(['bootcamp', 'tecnico']);

    await expect(resolveCatalogItem(t.ctx, { kind: KIND, code: 'bootcamp', on: ON, legalEntityId: brazil.id }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.catalog.errors.mapping_required', params: { pack: 'br' } });
    expect(await resolveCatalogItem(t.ctx, { kind: KIND, code: 'bootcamp', on: ON, legalEntityId: lisbon.id })).toMatchObject({ source: 'organization', official: null });
    expect(await resolveCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', on: ON, legalEntityId: brazil.id }))
      .toMatchObject({ source: 'organization', official: { pack: 'br', code: '07', version: '2018.1' } });
    expect(await resolveCatalogItem(t.ctx, { kind: KIND, code: '09', on: ON, legalEntityId: brazil.id }))
      .toEqual({ kind: KIND, code: '09', source: 'pack', labelKey: 'huvela.pack.br.catalog.education_level.level_09', labels: {}, official: { pack: 'br', code: '09', version: '2018.1' } });
    await expect(resolveCatalogItem(t.ctx, { kind: KIND, code: 'nada', on: ON, legalEntityId: brazil.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(resolveCatalogItem(t.ctx, { kind: KIND, code: '09', on: day('2028-03-01'), legalEntityId: brazil.id })).rejects.toMatchObject({ code: 'stale_dataset' });

    const detail = await catalogKindDetail(t.ctx, { kind: KIND, on: ON });
    expect(detail.tables.map(table => [table.pack, table.status, table.version, table.mappingRequired, table.items.length])).toEqual([
      ['br', 'found', '2018.1', true, 12],
      ['generic', 'found', '2011.1', false, 9],
    ]);
    expect(detail.items.map(item => [item.code, item.needsMapping])).toEqual([['bootcamp', ['br']], ['tecnico', []]]);
    expect(bootcamp.id).toBe(detail.items[0]!.id);
  });

  it('relabels an item, refusing a stale version', async () => {
    const t = await createTestContext();
    await arrange(t);
    const item = await addCatalogItem(t.ctx, { kind: KIND, code: 'mba', labels: labels('MBA') });
    const relabelled = await expectAuditEvent(t, {
      action: 'catalog.item.relabeled',
      subject: { kind: 'catalog_item', id: item.id! },
    }, () => relabelCatalogItem(t.ctx, { id: item.id!, labels: { 'pt-br': 'MBA executivo', 'es': 'MBA ejecutivo' } }, { expectedVersion: 1 }));
    expect(relabelled).toMatchObject({ labels: { 'pt-br': 'MBA executivo', 'es': 'MBA ejecutivo' }, version: 2 });
    await expect(relabelCatalogItem(t.ctx, { id: item.id!, labels: labels('MBA') }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('deactivates an item from a date: offered before, not after, never deleted', async () => {
    const t = await createTestContext();
    const { lisbon } = await arrange(t);
    const item = await addCatalogItem(t.ctx, { kind: KIND, code: 'supletivo', labels: labels('Supletivo'), activeFrom: day('2024-01-01') });
    await expectAuditEvent(t, {
      action: 'catalog.item.deactivated',
      changed: [{ field: 'catalog_item.active_until', from: null, to: '2026-07-01' }],
    }, () => deactivateCatalogItem(t.ctx, { id: item.id!, from: day('2026-07-01') }));
    const codes = async (on: string) => (await catalogItems(t.ctx, { kind: KIND, on: day(on), legalEntityId: lisbon.id })).items.map(entry => entry.code);
    expect(await codes('2026-06-30')).toContain('supletivo');
    expect(await codes('2026-07-01')).not.toContain('supletivo');
    expect(await resolveCatalogItem(t.ctx, { kind: KIND, code: 'supletivo', on: day('2025-05-05'), legalEntityId: lisbon.id })).toMatchObject({ code: 'supletivo' });
    await expect(deactivateCatalogItem(t.ctx, { id: item.id!, from: day('2026-08-01') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'already_inactive' } });
    await expect(deactivateCatalogItem(t.ctx, { id: item.id!, from: day('2023-01-01') })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'deactivate_before_start' } });
    expect((await catalogKindDetail(t.ctx, { kind: KIND, on: ON })).items).toEqual([expect.objectContaining({ code: 'supletivo', active: false, activeUntil: '2026-07-01' })]);
  });

  it('holds Organization Items only for a kind without an official table', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    const colours = defineCatalogKind({ key: 'test.colour', labelKey: 'huvela.catalog.kinds.education_level' });
    const undo = registerCatalogKind(colours);
    try {
      await addCatalogItem(t.ctx, { kind: colours.key, code: '07', labels: labels('Azul') });
      const view = await catalogItems(t.ctx, { kind: colours.key, on: ON, legalEntityId: brazil.id });
      expect(view.kind.official).toBe(false);
      expect(view.items.map(item => [item.code, item.source])).toEqual([['07', 'organization']]);
      expect((await catalogKindDetail(t.ctx, { kind: colours.key })).tables).toEqual([]);
    }
    finally {
      undo();
    }
  });

  it('inserts an area\'s starter items once, with their system labels, leaving the Organization\'s own codes alone', async () => {
    const t = await createTestContext();
    await arrange(t);
    await addCatalogItem(t.ctx, { kind: KIND, code: 'bootcamp', labels: labels('Nosso bootcamp') });
    const off = registerDefaults('test-catalog-starters', defineDefaults(catalogStarterItems(educationLevel, [
      { code: 'bootcamp', labelKey: 'huvela.catalog.kinds.education_level' },
      { code: 'tecnico', labelKey: 'huvela.catalog.kinds.education_level', mapping: { pack: 'br', code: '07' } },
    ])));
    try {
      await ensureDefaults(t.ctx);
      await ensureDefaults(t.ctx);
    }
    finally {
      off();
    }
    const detail = await catalogKindDetail(t.ctx, { kind: KIND, on: ON });
    expect(detail.items.map(item => [item.code, item.labelKey, item.labels, item.mapping?.code ?? null])).toEqual([
      ['bootcamp', null, labels('Nosso bootcamp'), null],
      ['tecnico', 'huvela.catalog.kinds.education_level', {}, '07'],
    ]);
  });
});

/**
 * A statutory dataset in an area's own shape, as time off's `time-off.absence-types` is: full
 * attributes per type, of which the Catalog shows the code and the label. Fictional.
 */
interface LeaveTypesContent {
  readonly types: readonly { readonly code: string; readonly labelKey: string; readonly category: string; readonly officialCode: string | null }[];
}

const leaveTypes2026: LeaveTypesContent = {
  types: [
    { code: 'br.vacation', labelKey: 'huvela.catalog.kinds.education_level', category: 'vacation', officialCode: '15' },
    { code: 'br.sickness', labelKey: 'huvela.catalog.kinds.education_level', category: 'sickness', officialCode: null },
  ],
};

const leaveTypesTable = defineStatutoryDataset<LeaveTypesContent>(br, {
  key: 'test.leave-types',
  labelKey: 'huvela.catalog.kinds.education_level',
  versions: [{
    version: '2026.1', validFrom: '2026-01-01', validTo: null, publishedAt: '2025-12-20', coverageUntil: '2027-12-31',
    sources: [{ title: 'Fictional table for the test' }], hash: contentHash(leaveTypes2026), content: leaveTypes2026,
  }],
});

const leaveType = defineCatalogKind<LeaveTypesContent>({
  key: 'test.leave_type',
  labelKey: 'huvela.catalog.kinds.education_level',
  dataset: 'test.leave-types',
  project: content => ({ mappingRequired: false, items: content.types.map(type => ({ code: type.code, labelKey: type.labelKey })) }),
});

describe('a kind with a statutory projection', () => {
  it('lists the pack\'s items with their codes and table version beside the Organization\'s own', async () => {
    const t = await createTestContext();
    const { brazil } = await arrange(t);
    const undo = [registerDataset(leaveTypesTable), registerCatalogKind(leaveType)];
    try {
      await addCatalogItem(t.ctx, { kind: leaveType.key, code: 'day_off_birthday', labels: labels('Folga de aniversário'), activeFrom: day('2026-01-01') });
      const offered = await catalogItems(t.ctx, { kind: leaveType.key, on: ON, legalEntityId: brazil.id });
      expect(offered.kind.official).toBe(true);
      expect(offered.items.map(item => [item.source, item.code, item.pack, item.tableVersion])).toEqual([
        ['pack', 'br.vacation', 'br', '2026.1'],
        ['pack', 'br.sickness', 'br', '2026.1'],
        ['organization', 'day_off_birthday', null, null],
      ]);
      const detail = await catalogKindDetail(t.ctx, { kind: leaveType.key, on: ON });
      expect(detail.tables.map(table => [table.pack, table.status])).toEqual([['br', 'found'], ['generic', 'unsupported']]);
      expect(detail.tables[0]).toEqual(expect.objectContaining({
        pack: 'br',
        status: 'found',
        version: '2026.1',
        mappingRequired: false,
        items: [
          expect.objectContaining({ code: 'br.vacation', labelKey: 'huvela.catalog.kinds.education_level', source: 'pack' }),
          expect.objectContaining({ code: 'br.sickness', source: 'pack' }),
        ],
      }));
      expect(await resolveCatalogItem(t.ctx, { kind: leaveType.key, code: 'br.vacation', on: ON, legalEntityId: brazil.id }))
        .toMatchObject({ source: 'pack', official: { pack: 'br', code: 'br.vacation', version: '2026.1' } });
    }
    finally {
      for (const step of undo.reverse()) step();
    }
  });

  it('is refused without a dataset to project', () => {
    expect(() => defineCatalogKind<LeaveTypesContent>({ key: 'test.leave_type', labelKey: 'x', project: () => ({ mappingRequired: false, items: [] }) }))
      .toThrow(/projection needs a dataset/);
  });
});

describe('the demo', () => {
  it('mixes Official Items with mapped, unmapped and retired Organization Items', async () => {
    const t = await createTestContext();
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'catalog', demo: demo! }] });
    const detail = await catalogKindDetail(t.ctx, { kind: KIND });
    expect(detail.tables.map(table => table.pack)).toEqual(['br', 'generic']);
    expect(detail.items.map(item => [item.code, item.mapping?.code ?? null, item.active, item.needsMapping])).toEqual([
      ['bootcamp', null, true, ['br']],
      ['mba', '10', true, []],
      ['supletivo', '05', false, []],
      ['tecnico', '07', true, []],
    ]);
  });
});

describe('routes', () => {
  it('adds, relabels, maps and deactivates through the screens API, with If-Match', async () => {
    const t = await createTestContext({ permissions: ['huvela.catalog.view', 'huvela.catalog.manage', 'huvela.self.use'] });
    const { brazil } = await arrange(t);
    const added = await t.request(addItemRoute, { method: 'POST', body: { kind: KIND, code: 'tecnico', labels: labels('Técnico') } });
    expect(added).toMatchObject({ status: 201, body: { code: 'tecnico', version: 1 } });
    const id = (added.body as { id: string }).id;
    expect(await t.request(relabelRoute, { method: 'PATCH', params: { id }, body: { labels: labels('Curso técnico') }, headers: { 'if-match': '"1"' } }))
      .toMatchObject({ status: 200, body: { version: 2 } });
    expect(await t.request(mappingRoute, { method: 'PUT', params: { id }, body: { mapping: { pack: 'br', code: '07' } }, headers: { 'if-match': '"1"' } }))
      .toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    expect(await t.request(mappingRoute, { method: 'PUT', params: { id }, body: { mapping: { pack: 'br', code: '07' } }, headers: { 'if-match': '"2"' } }))
      .toMatchObject({ status: 200, body: { mapping: { code: '07' }, version: 3 } });
    const options = await t.request(itemsRoute, { method: 'GET', query: { kind: KIND, legalEntityId: brazil.id, on: '2026-11-14' } });
    expect((options.body as { items: { code: string }[] }).items.map(item => item.code)).toContain('tecnico');
    expect(await t.request(deactivateRoute, { method: 'POST', params: { id }, body: { from: '2099-01-01' }, headers: { 'if-match': '"3"' } }))
      .toMatchObject({ status: 200, body: { activeUntil: '2099-01-01' } });
    expect(await t.request(kindRoute, { method: 'GET', params: { kind: KIND } })).toMatchObject({ status: 200, body: { kind: { key: KIND } } });
  });
});

const addItem = async (t: TestContext) => {
  await arrange(t);
  return addCatalogItem(t.ctx, { kind: KIND, code: 'tecnico', labels: labels('Técnico') });
};

describeAccessCases({
  name: 'GET /api/huvela/ui/catalog/items',
  route: itemsRoute,
  arrange: async (t) => {
    await addItem(t);
    return { method: 'GET', query: { kind: KIND } };
  },
  anotherOrganization: response => expect(JSON.stringify(response.body)).not.toContain('tecnico'),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/catalog/kinds',
  route: kindsRoute,
  arrange: async (t) => {
    await addItem(t);
    return { method: 'GET' };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ kinds: expect.arrayContaining([expect.objectContaining({ key: KIND, organizationItems: 0 })]) }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/catalog/kinds/[kind]',
  route: kindRoute,
  arrange: async (t) => {
    await addItem(t);
    return { method: 'GET', params: { kind: KIND } };
  },
  anotherOrganization: response => expect(response.body).toMatchObject({ items: [] }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/catalog/items',
  route: addItemRoute,
  arrange: async (t) => {
    await arrange(t);
    return { method: 'POST', body: { kind: KIND, code: 'tecnico', labels: labels('Técnico') } };
  },
  anotherOrganization: response => expect(response.status).toBe(201),
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/catalog/items/[id]',
  route: relabelRoute,
  arrange: async (t) => {
    const item = await addItem(t);
    return { method: 'PATCH', params: { id: item.id! }, body: { labels: labels('Curso técnico') } };
  },
});

describeAccessCases({
  name: 'POST /api/huvela/ui/catalog/items/[id]/deactivate',
  route: deactivateRoute,
  arrange: async (t) => {
    const item = await addItem(t);
    return { method: 'POST', params: { id: item.id! }, body: { from: '2099-01-01' } };
  },
});

describeAccessCases({
  name: 'PUT /api/huvela/ui/catalog/items/[id]/mapping',
  route: mappingRoute,
  arrange: async (t) => {
    const item = await addItem(t);
    return { method: 'PUT', params: { id: item.id! }, body: { mapping: null } };
  },
});
