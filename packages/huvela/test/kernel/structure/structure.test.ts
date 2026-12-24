/**
 * The structure module through its entry point: success, typed errors, audit events, a version
 * conflict, the employment context over the fake people port, natural-key saves, the first run,
 * Organization scoping in the database, and the access cases of its routes.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import { countryPacks } from '../../../server/kernel/country';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import { homeCards } from '../../../server/kernel/nav';
import { existingData } from '../../../server/kernel/seeding';
import {
  changeEstablishment, changeLegalEntity, checkWorkSetting, createEstablishment, createLegalEntity, createWorkLocation, deactivateEstablishment,
  deactivateLegalEntity, employmentContext, firstRun, getEstablishment, listEstablishments, listLegalEntities, planEstablishment,
  planLegalEntity, saveEstablishment, saveLegalEntity, searchEstablishments, searchLegalEntities, searchWorkLocations, structureChoices, structureStatus, timeZoneFor,
} from '../../../server/kernel/structure';
import { demo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import establishmentsRoute from '../../../server/api/huvela/ui/structure/establishments.get';
import firstRunRoute from '../../../server/api/huvela/ui/structure/first-run.post';
import createLegalEntityRoute from '../../../server/api/huvela/ui/structure/legal-entities.post';
import legalEntityRoute from '../../../server/api/huvela/ui/structure/legal-entities/[id].get';
import changeLegalEntityRoute from '../../../server/api/huvela/ui/structure/legal-entities/[id].patch';
import searchLegalEntitiesRoute from '../../../server/api/huvela/ui/structure/legal-entities/search.get';
import {
  type TestContext, createTestContext, describeAccessCases, expectAuditEvent, recordTestAuditEvent,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const SAO_PAULO = TimeZone.parse('America/Sao_Paulo');
const MANAUS = TimeZone.parse('America/Manaus');
const LISBON = TimeZone.parse('Europe/Lisbon');

const ALPHA_ROOT = fictionalCnpjRoot('structure-test:alpha');
const ALPHA = cnpjOf(ALPHA_ROOT, 1);
const ALPHA_PLANT = cnpjOf(ALPHA_ROOT, 2);
const BETA = cnpjOf(fictionalCnpjRoot('structure-test:beta'), 1);
/** The same CNPJ with its last check digit changed. */
const WRONG_DIGITS = `${ALPHA.slice(0, 13)}${(Number(ALPHA[13]) + 1) % 10}`;

const alpha = { country: 'BR', taxId: ALPHA, legalName: 'Alfa Teste Indústria Ltda.', tradeName: 'Alfa', currency: 'BRL', timeZone: SAO_PAULO };
const lisbonCompany = { country: 'PT', taxId: '500000000', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: LISBON };

async function headOffice(t: TestContext) {
  const entity = await createLegalEntity(t.ctx, alpha);
  const office = await createEstablishment(t.ctx, {
    legalEntityId: entity.id,
    registrationNumber: ALPHA,
    headOffice: true,
    openedOn: day('2020-01-01'),
    name: 'Sede São Paulo',
    subdivision: 'sp',
  });
  return { entity, office };
}

describe('Legal Entities', () => {
  it('creates one with its identifier validated and formatted by the Country Pack', async () => {
    const t = await createTestContext();
    const entity = await createLegalEntity(t.ctx, { ...alpha, taxId: `${ALPHA.slice(0, 2)}.${ALPHA.slice(2, 5)}.${ALPHA.slice(5, 8)}/${ALPHA.slice(8, 12)}-${ALPHA.slice(12)}` });
    expect(entity).toMatchObject({
      country: 'BR', pack: 'br', taxIdKind: 'cnpj', taxId: ALPHA, displayName: 'Alfa', currency: 'BRL', timeZone: SAO_PAULO, active: true, version: 1,
    });
    expect(entity.taxIdFormatted).toMatch(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/);
    const lisbon = await createLegalEntity(t.ctx, lisbonCompany);
    expect(lisbon).toMatchObject({ pack: 'generic', taxIdKind: 'tax_id', taxId: '500000000' });
    expect((await listLegalEntities(t.ctx, {})).map(item => item.legalName)).toEqual(['Alfa Europa, Lda.', 'Alfa Teste Indústria Ltda.']);
  });

  it('refuses an identifier that is invalid for the country, naming the field', async () => {
    const t = await createTestContext();
    await expect(createLegalEntity(t.ctx, { ...alpha, taxId: WRONG_DIGITS })).rejects.toMatchObject({
      code: 'invalid_input',
      i18nKey: 'huvela.country.identifiers.invalid.check_digits',
      details: { issues: [{ path: ['taxId'] }] },
    });
    await expect(createLegalEntity(t.ctx, { ...alpha, taxIdKind: 'nif' })).rejects.toMatchObject({
      code: 'invalid_input',
      details: { issues: [{ path: ['taxIdKind'] }] },
    });
  });

  it('refuses a second Legal Entity with the same tax identifier', async () => {
    const t = await createTestContext();
    await createLegalEntity(t.ctx, alpha);
    await expect(createLegalEntity(t.ctx, { ...alpha, legalName: 'Outra' })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      i18nKey: 'huvela.structure.errors.duplicate_tax_id',
    });
  });

  it('records who created and who changed it, with what changed', async () => {
    const t = await createTestContext();
    const entity = await expectAuditEvent(t, {
      action: 'structure.legal_entity.created',
      subject: { kind: 'legal_entity' },
    }, () => createLegalEntity(t.ctx, alpha));
    await expectAuditEvent(t, {
      action: 'structure.legal_entity.changed',
      subject: { kind: 'legal_entity', id: entity.id },
      changed: [{ field: 'legal_entity.trade_name', from: 'Alfa', to: 'Alfa Indústria' }],
    }, () => changeLegalEntity(t.ctx, { id: entity.id, tradeName: 'Alfa Indústria' }, { expectedVersion: 1 }));
  });

  it('refuses a change based on a stale version', async () => {
    const t = await createTestContext();
    const entity = await createLegalEntity(t.ctx, alpha);
    await changeLegalEntity(t.ctx, { id: entity.id, currency: 'USD' }, { expectedVersion: 1 });
    await expect(changeLegalEntity(t.ctx, { id: entity.id, tradeName: 'Late' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict', details: { expected: 1, current: 2 } });
  });

  it('is deactivated only once none of its Establishments is in use', async () => {
    const t = await createTestContext();
    const { entity, office } = await headOffice(t);
    await expect(deactivateLegalEntity(t.ctx, { id: entity.id })).rejects.toMatchObject({ i18nKey: 'huvela.structure.errors.has_active_establishments' });
    await deactivateEstablishment(t.ctx, { id: office.id, on: day('2026-11-14') });
    const done = await deactivateLegalEntity(t.ctx, { id: entity.id, on: day('2026-11-14') });
    expect(done).toMatchObject({ active: false, deactivatedOn: '2026-11-14' });
    expect(await listLegalEntities(t.ctx, {})).toEqual([]);
    expect(await listLegalEntities(t.ctx, { includeInactive: true })).toHaveLength(1);
  });

  it('gives the countries in use to the Country packs page, and tells the demo runner the Organization has data', async () => {
    const t = await createTestContext();
    expect(await existingData(t.ctx, {})).not.toContain('structure.legal_entity');
    await createLegalEntity(t.ctx, alpha);
    await createLegalEntity(t.ctx, lisbonCompany);
    const view = await countryPacks(t.ctx, { on: day('2026-11-14') });
    expect(view.packs.map(pack => [pack.code, pack.countriesInUse])).toEqual([['br', ['BR']], ['generic', ['PT']]]);
    expect(await existingData(t.ctx, {})).toContain('structure.legal_entity');
  });
});

describe('Establishments', () => {
  it('takes the Legal Entity\'s identifier kind and time zone by default', async () => {
    const t = await createTestContext();
    const { office } = await headOffice(t);
    expect(office).toMatchObject({
      registrationKind: 'cnpj',
      registrationNumber: ALPHA,
      headOffice: true,
      attributes: { name: 'Sede São Paulo', subdivision: 'SP', timeZone: SAO_PAULO, from: '2020-01-01', to: null },
      jurisdiction: { country: 'BR', subdivision: 'SP', municipalityCode: null },
    });
  });

  it('refuses a duplicate registration number and a second head office', async () => {
    const t = await createTestContext();
    const { entity } = await headOffice(t);
    await expect(createEstablishment(t.ctx, { legalEntityId: entity.id, registrationNumber: ALPHA, name: 'Outra' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.structure.errors.duplicate_registration_number', details: { issues: [{ path: ['registrationNumber'] }] } });
    await expect(createEstablishment(t.ctx, { legalEntityId: entity.id, registrationNumber: ALPHA_PLANT, name: 'Fábrica', headOffice: true }))
      .rejects.toMatchObject({ i18nKey: 'huvela.structure.errors.head_office_taken' });
  });

  it('keeps the attributes that change as a Timeline, so a past date reads the old values', async () => {
    const t = await createTestContext();
    const { office } = await headOffice(t);
    const changed = await changeEstablishment(t.ctx, {
      id: office.id, from: day('2026-03-01'), name: 'Fábrica Manaus', subdivision: 'AM', timeZone: MANAUS, reason: 'Moved',
    }, { expectedVersion: 1 });
    expect(changed).toMatchObject({ version: 2, attributes: { name: 'Fábrica Manaus', timeZone: MANAUS, from: '2026-03-01' } });
    const before = await getEstablishment(t.ctx, { id: office.id, on: day('2026-02-28') });
    expect(before.attributes).toMatchObject({ name: 'Sede São Paulo', timeZone: SAO_PAULO, to: '2026-03-01' });
    expect(before.history.map(row => [row.from, row.name])).toEqual([['2020-01-01', 'Sede São Paulo'], ['2026-03-01', 'Fábrica Manaus']]);
    await expect(changeEstablishment(t.ctx, { id: office.id, from: day('2019-01-01'), name: 'Antes' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.structure.errors.before_opening' });
  });

  it('lists only the Organization\'s, with the attributes of the date asked', async () => {
    const t = await createTestContext();
    const { entity } = await headOffice(t);
    await createEstablishment(t.ctx, { legalEntityId: entity.id, registrationNumber: ALPHA_PLANT, name: 'Fábrica', timeZone: MANAUS, openedOn: day('2026-06-01') });
    const early = await listEstablishments(t.ctx, { on: day('2026-01-01') });
    expect(early.map(item => item.attributes?.name ?? null)).toEqual(['Sede São Paulo', null]);
    const other = await t.otherOrganization();
    expect(await listEstablishments(other.ctx, {})).toEqual([]);
  });

  it('cannot reference a Legal Entity of another Organization: the database refuses it', async () => {
    const t = await createTestContext();
    const { entity } = await headOffice(t);
    const other = await t.otherOrganization();
    const refused = await t.db.execute(sql`
      insert into huvela.establishment (id, organization_id, legal_entity_id, registration_kind, registration_number, opened_on)
      values (gen_random_uuid(), ${other.ctx.organization.id}, ${entity.id}, 'cnpj', ${ALPHA_PLANT}, '2026-01-01')
    `).then(() => null, (error: Error) => error);
    expect(String((refused?.cause as Error | undefined)?.message ?? refused)).toMatch(/establishment_legal_entity_id_fk/);
  });
});

describe('the employment context', () => {
  async function group(t: TestContext) {
    const { entity, office } = await headOffice(t);
    const plant = await createEstablishment(t.ctx, {
      legalEntityId: entity.id, registrationNumber: ALPHA_PLANT, name: 'Fábrica Manaus', subdivision: 'AM', municipalityCode: '1302603', timeZone: MANAUS, openedOn: day('2020-01-01'),
    });
    const floor = await createWorkLocation(t.ctx, { establishmentId: plant.id, kind: 'plant', name: 'Chão de fábrica' });
    const other = await createLegalEntity(t.ctx, { ...alpha, taxId: BETA, legalName: 'Beta Logística Ltda.', tradeName: null });
    const otherOffice = await createEstablishment(t.ctx, { legalEntityId: other.id, registrationNumber: BETA, name: 'Sede Beta', openedOn: day('2020-01-01') });
    return { entity, office, plant, floor, other, otherOffice };
  }

  it('reads the work setting on each side of an assignment change through the people port', async () => {
    const t = await createTestContext();
    const { entity, office, plant, floor } = await group(t);
    const worker = t.people.addRelationship({ name: 'Rita Lopes', legalEntityId: entity.id, start: day('2024-01-02'), establishmentId: office.id });
    const transfer = day('2026-12-01');
    t.people.workSetting = async (_ctx, { on }) => (on < transfer
      ? { establishmentId: office.id, workLocationId: null, arrangement: 'hybrid' }
      : { establishmentId: plant.id, workLocationId: floor.id, arrangement: 'on_site' });

    const before = await employmentContext(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-11-30') });
    expect(before).toMatchObject({
      legalEntity: { id: entity.id, country: 'BR', pack: 'br', currency: 'BRL' },
      establishment: { id: office.id, name: 'Sede São Paulo', timeZone: SAO_PAULO },
      workLocation: null,
      arrangement: 'hybrid',
      jurisdictions: { placeOfWork: { country: 'BR', subdivision: 'SP' } },
      timeZone: { zone: SAO_PAULO, source: 'establishment', fallback: false },
    });
    const after = await employmentContext(t.ctx, { relationshipId: worker.relationshipId, date: transfer });
    expect(after).toMatchObject({
      establishment: { id: plant.id, name: 'Fábrica Manaus' },
      workLocation: { id: floor.id, kind: 'plant' },
      arrangement: 'on_site',
      jurisdictions: { placeOfWork: { country: 'BR', subdivision: 'AM', municipalityCode: '1302603' } },
      timeZone: { zone: MANAUS, source: 'establishment', fallback: false },
    });
  });

  it('says the work setting is unknown before the cutover and flags the Legal Entity\'s zone as a fallback', async () => {
    const t = await createTestContext();
    const { entity, plant } = await group(t);
    const imported = t.people.addRelationship({
      name: 'Davi Matos', legalEntityId: entity.id, start: day('2015-03-02'), establishmentId: plant.id, workSettingFrom: day('2026-01-01'),
    });
    const context = await employmentContext(t.ctx, { relationshipId: imported.relationshipId, date: day('2025-06-30') });
    expect(context).toMatchObject({
      legalEntity: { id: entity.id },
      establishment: 'unknown',
      workLocation: 'unknown',
      arrangement: 'unknown',
      jurisdictions: { establishment: 'unknown', placeOfWork: 'unknown' },
      timeZone: { zone: SAO_PAULO, source: 'legal_entity', fallback: true },
    });
  });

  it('refuses a work setting at an Establishment of another Legal Entity, and a date the relationship is not in force', async () => {
    const t = await createTestContext();
    const { entity, other, otherOffice } = await group(t);
    const worker = t.people.addRelationship({ name: 'Ana Prado', legalEntityId: entity.id, start: day('2024-01-02'), end: day('2026-06-30'), establishmentId: otherOffice.id });
    await expect(employmentContext(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-01-10') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.structure.errors.establishment_of_another_legal_entity' });
    await expect(checkWorkSetting(t.ctx, { legalEntityId: entity.id, establishmentId: otherOffice.id, on: day('2026-01-10') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.structure.errors.establishment_of_another_legal_entity' });
    await expect(checkWorkSetting(t.ctx, { legalEntityId: other.id, establishmentId: otherOffice.id, on: day('2026-01-10') })).resolves.toBeUndefined();
    await expect(employmentContext(t.ctx, { relationshipId: worker.relationshipId, date: day('2026-07-01') }))
      .rejects.toMatchObject({ i18nKey: 'huvela.structure.errors.not_in_force' });
  });

  it('resolves a place\'s time zone by the same rule', async () => {
    const t = await createTestContext();
    const { entity, plant, floor } = await group(t);
    const on = day('2026-11-14');
    expect(await timeZoneFor(t.ctx, { legalEntityId: entity.id, on })).toEqual({ zone: SAO_PAULO, source: 'legal_entity', fallback: false });
    expect(await timeZoneFor(t.ctx, { legalEntityId: entity.id, establishmentId: plant.id, workLocationId: floor.id, on }))
      .toEqual({ zone: MANAUS, source: 'establishment', fallback: false });
  });
});

/** An Import Run stands for any command that saves records by natural key and records its own event. */
const importRun = defineCommand('test.importRun', async (ctx, input: { run: (ctx: CommandContext) => Promise<unknown> }) => {
  await recordTestAuditEvent(ctx);
  return input.run(ctx);
});

describe('natural keys, for import', () => {
  it('creates a Legal Entity by its key, updates it by the same key, and reports it unchanged when nothing differs', async () => {
    const t = await createTestContext();
    expect(await planLegalEntity(t.ctx, alpha)).toEqual({ outcome: 'create' });
    const created = await saveLegalEntity(t.ctx, alpha);
    expect(created).toMatchObject({ outcome: 'created', record: { taxId: ALPHA } });
    const unchanged = await planLegalEntity(t.ctx, alpha);
    expect(unchanged).toEqual({ outcome: 'unchanged', id: created.record.id, version: 1 });
    expect(await importRun(t.ctx, { run: ctx => saveLegalEntity(ctx, alpha) })).toMatchObject({ outcome: 'unchanged' });
    const renamed = { ...alpha, legalName: 'Alfa Teste Indústria e Comércio Ltda.' };
    expect(await planLegalEntity(t.ctx, renamed)).toEqual({ outcome: 'update', id: created.record.id, version: 1, fields: ['legalName'] });
    expect(await saveLegalEntity(t.ctx, renamed)).toMatchObject({ outcome: 'updated', record: { legalName: renamed.legalName, version: 2 } });
  });

  it('does the same for an Establishment keyed by its Legal Entity and registration number', async () => {
    const t = await createTestContext();
    const entity = await createLegalEntity(t.ctx, alpha);
    const plant = { legalEntityId: entity.id, registrationNumber: ALPHA_PLANT, name: 'Fábrica Manaus', timeZone: MANAUS, openedOn: day('2020-01-01') };
    expect(await planEstablishment(t.ctx, plant)).toEqual({ outcome: 'create' });
    const created = await saveEstablishment(t.ctx, plant);
    expect(created.outcome).toBe('created');
    expect(await planEstablishment(t.ctx, plant)).toMatchObject({ outcome: 'unchanged', id: created.record.id });
    expect(await importRun(t.ctx, { run: ctx => saveEstablishment(ctx, plant) })).toMatchObject({ outcome: 'unchanged' });
    const renamed = { ...plant, name: 'Fábrica de Manaus', from: day('2026-11-14') };
    expect(await planEstablishment(t.ctx, renamed)).toMatchObject({ outcome: 'update', fields: ['name'] });
    expect(await saveEstablishment(t.ctx, renamed)).toMatchObject({ outcome: 'updated', record: { attributes: { name: 'Fábrica de Manaus', from: '2026-11-14' } } });
  });
});

describe('the first run', () => {
  it('creates one Legal Entity and its head office from a few answers, then is refused', async () => {
    const t = await createTestContext();
    expect(await structureStatus(t.ctx, {})).toMatchObject({ needsFirstRun: true, legalEntities: 0 });
    const result = await firstRun(t.ctx, { ...alpha, establishment: { subdivision: 'SP' } });
    expect(result.establishment).toMatchObject({
      legalEntityId: result.legalEntity.id, registrationNumber: ALPHA, headOffice: true, attributes: { name: 'Alfa', timeZone: SAO_PAULO },
    });
    expect(await structureStatus(t.ctx, {})).toMatchObject({ needsFirstRun: false, legalEntities: 1, establishments: 1 });
    const choices = await structureChoices(t.ctx, {});
    expect(choices.legalEntities).toEqual([{ id: result.legalEntity.id, name: 'Alfa', country: 'BR' }]);
    expect(choices.establishments).toHaveLength(1);
    await expect(firstRun(t.ctx, { ...alpha, taxId: BETA })).rejects.toMatchObject({ i18nKey: 'huvela.structure.errors.already_set_up' });
  });

  it('puts a first-run card on Home for whoever may set the structure up, until a Legal Entity exists', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use', 'huvela.structure.manage'] });
    const ids = async (ctx: TestContext['ctx']) => (await homeCards(ctx, {})).cards.map(card => card.id);
    expect(await ids(t.ctx)).toContain('structure.first-run');
    const viewer = await t.otherOrganization({ permissions: ['huvela.self.use'] });
    expect(await ids(viewer.ctx)).not.toContain('structure.first-run');
    await firstRun(t.ctx, alpha);
    expect(await ids(t.ctx)).not.toContain('structure.first-run');
  });

  it('registers the head office with the company\'s identifier where the country allows it, and asks otherwise', async () => {
    const t = await createTestContext();
    await expect(firstRun(t.ctx, { ...lisbonCompany, establishment: {} })).resolves.toMatchObject({ establishment: { registrationNumber: '500000000' } });
    const household = await createTestContext();
    const employer = { ...alpha, taxIdKind: 'cpf', taxId: fictionalCpf('structure-test:household'), legalName: 'Helena Prates', tradeName: null };
    await expect(firstRun(household.ctx, employer)).rejects.toMatchObject({
      code: 'invalid_input',
      details: { issues: [{ path: ['establishment', 'registrationNumber'] }] },
    });
  });
});

describe('the demo story', () => {
  it('seeds the group\'s three Legal Entities, four Establishments in three time zones and five Work Locations', async () => {
    const t = await createTestContext();
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo }] });
    const entities = await listLegalEntities(t.ctx, {});
    expect(entities.map(item => [item.country, item.pack])).toEqual([['PT', 'generic'], ['BR', 'br'], ['BR', 'br']]);
    const sites = await listEstablishments(t.ctx, {});
    expect(new Set(sites.map(item => item.attributes?.timeZone))).toEqual(new Set([SAO_PAULO, MANAUS, LISBON]));
    expect((await structureChoices(t.ctx, {})).workLocations).toHaveLength(5);
  });
});

describe('the list pages', () => {
  it('find a Legal Entity by its CNPJ with or without the mask, by name, in use or not, and by country', async () => {
    const t = await createTestContext();
    const { entity } = await headOffice(t);
    const lisbon = await createLegalEntity(t.ctx, lisbonCompany);
    const masked = entity.taxIdFormatted;
    const ids = (page: { items: readonly { id: string }[] }) => page.items.map(item => item.id);

    expect(ids(await searchLegalEntities(t.ctx, { q: ALPHA }))).toEqual([entity.id]);
    expect(ids(await searchLegalEntities(t.ctx, { q: masked }))).toEqual([entity.id]);
    expect(ids(await searchLegalEntities(t.ctx, { q: masked.slice(0, 10) }))).toEqual([entity.id]);
    expect(ids(await searchLegalEntities(t.ctx, { q: 'europa' }))).toEqual([lisbon.id]);
    expect(ids(await searchLegalEntities(t.ctx, { q: 'industria' }))).toEqual([entity.id]);
    expect(ids(await searchLegalEntities(t.ctx, { q: BETA }))).toEqual([]);
    expect(await searchLegalEntities(t.ctx, { country: ['PT'] })).toMatchObject({ total: 1, items: [{ id: lisbon.id }], countries: ['BR', 'PT'] });
    expect(await searchLegalEntities(t.ctx, { pageSize: 1, page: 2 })).toMatchObject({ total: 2, page: 2, pageSize: 1, items: [{ id: entity.id }] });

    await deactivateLegalEntity(t.ctx, { id: lisbon.id, on: day('2026-11-14') });
    expect(ids(await searchLegalEntities(t.ctx, {}))).toEqual([entity.id]);
    expect(ids(await searchLegalEntities(t.ctx, { includeInactive: true, q: 'europa' }))).toEqual([lisbon.id]);
    expect((await searchLegalEntities(t.ctx, { includeInactive: true })).total).toBe(2);

    const other = await t.otherOrganization();
    expect((await searchLegalEntities(other.ctx, { q: ALPHA })).total).toBe(0);
  });

  it('find an Establishment by its registration number with or without the mask, and a Work Location by name and kind', async () => {
    const t = await createTestContext();
    const { entity, office } = await headOffice(t);
    const plant = await createEstablishment(t.ctx, { legalEntityId: entity.id, registrationNumber: ALPHA_PLANT, name: 'Fábrica Manaus', timeZone: MANAUS });
    const floor = await createWorkLocation(t.ctx, { establishmentId: plant.id, kind: 'plant', name: 'Chão de fábrica' });
    await createWorkLocation(t.ctx, { establishmentId: office.id, kind: 'office', name: 'Escritório central' });
    const ids = (page: { items: readonly { id: string }[] }) => page.items.map(item => item.id);

    expect(ids(await searchEstablishments(t.ctx, { q: ALPHA_PLANT }))).toEqual([plant.id]);
    expect(ids(await searchEstablishments(t.ctx, { q: plant.registrationFormatted }))).toEqual([plant.id]);
    expect(ids(await searchEstablishments(t.ctx, { q: 'manaus' }))).toEqual([plant.id]);
    expect((await searchEstablishments(t.ctx, { legalEntityId: [entity.id] })).total).toBe(2);

    expect(ids(await searchWorkLocations(t.ctx, { q: 'fabrica' }))).toEqual([floor.id]);
    expect(ids(await searchWorkLocations(t.ctx, { kind: ['plant'] }))).toEqual([floor.id]);
    expect(ids(await searchWorkLocations(t.ctx, { establishmentId: [plant.id] }))).toEqual([floor.id]);

    const other = await t.otherOrganization();
    expect((await searchEstablishments(other.ctx, {})).total).toBe(0);
    expect((await searchWorkLocations(other.ctx, {})).total).toBe(0);
  });
});

describe('the routes', () => {
  it('create and change through the route wrapper, with typed errors for invalid input', async () => {
    const t = await createTestContext({ permissions: ['huvela.structure.manage', 'huvela.structure.view'] });
    const created = await t.request<{ id: string; version: number }>(createLegalEntityRoute, { method: 'POST', body: alpha });
    expect(created).toMatchObject({ status: 201, body: { taxId: ALPHA, version: 1 } });
    const changed = await t.request(changeLegalEntityRoute, {
      method: 'PATCH', params: { id: created.body.id }, body: { tradeName: 'Alfa Nova' }, headers: { 'if-match': '"1"' },
    });
    expect(changed).toMatchObject({ status: 200, body: { tradeName: 'Alfa Nova', version: 2 } });
    const invalid = await t.request(createLegalEntityRoute, { method: 'POST', body: { ...alpha, taxId: WRONG_DIGITS } });
    expect(invalid).toMatchObject({ status: 400, body: { code: 'invalid_input', i18nKey: 'huvela.country.identifiers.invalid.check_digits' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/structure/legal-entities/[id]',
  route: legalEntityRoute,
  arrange: async (t) => {
    const entity = await createLegalEntity(t.ctx, alpha);
    return { params: { id: entity.id } };
  },
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/structure/legal-entities/[id]',
  route: changeLegalEntityRoute,
  arrange: async (t) => {
    const entity = await createLegalEntity(t.ctx, alpha);
    return { method: 'PATCH', params: { id: entity.id }, body: { tradeName: 'Renamed' } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/structure/establishments',
  route: establishmentsRoute,
  arrange: async (t) => {
    await headOffice(t);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/structure/legal-entities/search',
  route: searchLegalEntitiesRoute,
  arrange: async (t) => {
    await createLegalEntity(t.ctx, alpha);
    return { query: { q: ALPHA } };
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { total: 0, items: [] } }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/structure/first-run',
  route: firstRunRoute,
  arrange: async () => ({ method: 'POST', body: alpha }),
  anotherOrganization: response => expect(response.status).toBe(201),
});
