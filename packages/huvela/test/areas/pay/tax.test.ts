/**
 * Operation groups `tax` and `employer` of the `pay` area through the entry point: Tax Profiles and
 * Pay Declarations typed by the Brazil pack, Employer Pay Settings per Legal Entity and
 * Establishment, Tax Allocations with one default per Establishment and a relationship's own
 * override, each versioned by period; typed refusals, audit events and the records-only country.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  declarations, employerSettings, overrideTaxAllocation, saveDeclaration, saveEmployerSettings, saveTaxAllocation, saveTaxProfile, taxAllocationFor, taxProfile, taxRecords,
} from '../../../server/areas/pay';
import { privacy as taxPrivacy } from '../../../server/areas/pay/tax/privacy';
import { privacy as employerPrivacy } from '../../../server/areas/pay/employer/privacy';
import taxRecordsRoute from '../../../server/api/huvela/ui/pay/tax-records.get';
import { type TestContext, auditEventsOf, describeAccessCases, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';
import { day, hire, registerPayDefaults, world } from './records-world';

beforeAll(() => {
  registerPayDefaults();
});

afterAll(() => {
  vi.restoreAllMocks();
});

const actions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);

describe('Tax Profiles and Pay Declarations', () => {
  it('versions a Tax Profile by its first day and checks it against the pack\'s description', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const described = await taxRecords(t.ctx, { legalEntityId: br, date: day('2026-01-01') });
    expect(described).toMatchObject({ recordsOnly: false, taxProfile: { kind: 'tax_profile' } });

    await expect(saveTaxProfile(t.ctx, { relationshipId: hired.id, from: day('2026-01-01'), packData: { concurrentEmployment: true } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['packData', 'contributionIndicator'] }] } });
    await saveTaxProfile(t.ctx, { relationshipId: hired.id, from: day('2026-01-01'), packData: { concurrentEmployment: false } });
    await saveTaxProfile(t.ctx, { relationshipId: hired.id, from: day('2026-06-01'), packData: { concurrentEmployment: true, contributionIndicator: '2' }, reason: 'Segundo vínculo informado' });

    const march = (await taxProfile(t.ctx, { relationshipIds: [hired.id], date: day('2026-03-15') })).get(hired.id);
    const july = (await taxProfile(t.ctx, { relationshipIds: [hired.id], date: day('2026-07-15') })).get(hired.id);
    expect(march).toMatchObject({ packCode: 'br', packData: { concurrentEmployment: false }, from: '2026-01-01' });
    expect(july).toMatchObject({ packData: { concurrentEmployment: true, contributionIndicator: '2' }, from: '2026-06-01' });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.tax_profile.changed']));
  });

  it('records one declaration per kind and Pay Period, replaces it with its version, and refuses an unknown kind or a future day', async () => {
    const { t, br } = await world();
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const part = { employerTaxId: '11222333000181', category: '101', remuneration: '2100.00' };
    const base = { relationshipId: hired.id, kind: 'other_employers_remuneration', periodStart: day('2026-10-01'), declaredOn: day('2026-10-05') };
    await expect(saveDeclaration(t.ctx, { ...base, kind: 'unknown_kind', packData: part })).rejects.toMatchObject({ details: { rule: 'declaration_kind' } });
    await expect(saveDeclaration(t.ctx, { ...base, declaredOn: day('2026-12-01'), packData: part })).rejects.toMatchObject({ details: { rule: 'declared_in_future' } });
    await expect(saveDeclaration(t.ctx, { ...base, packData: { ...part, employerTaxId: '123' } })).rejects.toMatchObject({ code: 'invalid_input' });

    const first = await saveDeclaration(t.ctx, { ...base, packData: part });
    const entry = first.declarations.find(item => item.relationshipId === hired.id)!;
    await expect(saveDeclaration(t.ctx, { ...base, packData: { ...part, remuneration: '2300.00' } }, { expectedVersion: entry.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await saveDeclaration(t.ctx, { ...base, packData: { ...part, remuneration: '2300.00' } }, { expectedVersion: entry.version });

    const october = (await declarations(t.ctx, { relationshipIds: [hired.id], periodStart: day('2026-10-01') })).get(hired.id) ?? [];
    expect(october.map(item => [item.kind, item.packData.remuneration])).toEqual([['other_employers_remuneration', '2300.00']]);
    expect((await declarations(t.ctx, { relationshipIds: [hired.id], periodStart: day('2026-09-01') })).get(hired.id) ?? []).toEqual([]);
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.declaration.recorded', 'pay.declaration.replaced']));
  });

  it('keeps no typed part in a country without a pack', async () => {
    const { t, pt } = await world();
    const hired = await hire(t, { legalEntityId: pt, start: '2025-01-02' });
    expect(await taxRecords(t.ctx, { legalEntityId: pt })).toMatchObject({ recordsOnly: true, taxProfile: null, declarations: [] });
    await expect(saveTaxProfile(t.ctx, { relationshipId: hired.id, from: day('2026-01-01'), packData: { anything: 'x' } }))
      .rejects.toMatchObject({ details: { issues: [{ path: ['packData'] }] } });
  });
});

describe('Employer Pay Settings and Tax Allocations', () => {
  it('versions the settings of a Legal Entity and of an Establishment by period', async () => {
    const { t, br } = await world();
    const establishmentId = await testEstablishment(t, br);
    const place = { cnae: '2511000', fpas: '507', thirdPartyCode: '0079', rat: '3', fap: '1.2', fapYear: '2026' };
    await expect(saveEmployerSettings(t.ctx, { legalEntityId: br, from: day('2026-01-01'), packData: { taxClassification: '9' } }))
      .rejects.toMatchObject({ details: { issues: [{ path: ['packData', 'taxClassification'] }] } });
    await saveEmployerSettings(t.ctx, { legalEntityId: br, from: day('2026-01-01'), packData: { taxClassification: '99' } });
    await saveEmployerSettings(t.ctx, { legalEntityId: br, establishmentId, from: day('2026-01-01'), packData: place });
    await saveEmployerSettings(t.ctx, { legalEntityId: br, establishmentId, from: day('2026-07-01'), packData: { ...place, fap: '0.9' }, reason: 'FAP publicado' });

    const march = await employerSettings(t.ctx, { legalEntityId: br, date: day('2026-03-01') });
    expect(march.map(item => [item.scope, item.packData.fap ?? item.packData.taxClassification, item.from, item.to])).toEqual([
      ['legal_entity', '99', '2026-01-01', null],
      ['establishment', '1.2', '2026-01-01', '2026-06-30'],
    ]);
    const august = await employerSettings(t.ctx, { legalEntityId: br, date: day('2026-08-01') });
    const office = august.find(item => item.scope === 'establishment')!;
    expect(office).toMatchObject({ from: '2026-07-01', to: null, packData: { fap: '0.9' } });
    expect(office.history.map(item => item.from)).toEqual(['2026-07-01', '2026-01-01']);
  });

  it('gives a relationship its Establishment\'s default Tax Allocation, or its own override from a day', async () => {
    const { t, br } = await world();
    const establishmentId = await testEstablishment(t, br);
    const hired = await hire(t, { legalEntityId: br, start: '2025-01-02' });
    const part = { fpas: '507', thirdPartyCode: '0079' };
    await expect(saveTaxAllocation(t.ctx, { legalEntityId: br, code: 'LOT-01', name: 'Fábrica', kind: '01', isDefault: true, activeFrom: day('2020-01-01'), packData: part }))
      .rejects.toMatchObject({ details: { rule: 'default_needs_establishment' } });
    await expect(saveTaxAllocation(t.ctx, { legalEntityId: br, code: 'LOT-01', name: 'Fábrica', kind: 'X', establishmentId, activeFrom: day('2020-01-01'), packData: part }))
      .rejects.toMatchObject({ details: { rule: 'allocation_kind' } });
    const plant = await saveTaxAllocation(t.ctx, { legalEntityId: br, code: 'LOT-01', name: 'Fábrica', kind: '01', establishmentId, isDefault: true, activeFrom: day('2020-01-01'), packData: part });
    const works = await saveTaxAllocation(t.ctx, { legalEntityId: br, code: 'LOT-02', name: 'Obra Fictícia', kind: '04', activeFrom: day('2026-01-01'), packData: part });
    await expect(saveTaxAllocation(t.ctx, { legalEntityId: br, code: 'LOT-02', name: 'Outra', kind: '04', activeFrom: day('2026-01-01'), packData: part }))
      .rejects.toMatchObject({ details: { rule: 'allocation_code_taken' } });

    const read = async (date: string) => (await taxAllocationFor(t.ctx, { relationshipIds: [hired.id], date: day(date) })).get(hired.id);
    expect(await read('2026-03-01')).toMatchObject({ source: 'establishment_default', allocation: { id: plant.id } });
    await expect(overrideTaxAllocation(t.ctx, { relationshipId: hired.id, allocationId: works.id, from: day('2025-06-01'), reason: 'Obra' })).rejects.toMatchObject({ details: { rule: 'allocation_inactive' } });
    await overrideTaxAllocation(t.ctx, { relationshipId: hired.id, allocationId: works.id, from: day('2026-04-01'), reason: 'Cedido à obra' });
    await overrideTaxAllocation(t.ctx, { relationshipId: hired.id, allocationId: null, from: day('2026-09-01'), reason: 'Retorno à fábrica' });
    expect(await read('2026-03-01')).toMatchObject({ source: 'establishment_default' });
    expect(await read('2026-05-01')).toMatchObject({ source: 'override', allocation: { id: works.id } });
    expect(await read('2026-10-01')).toMatchObject({ source: 'establishment_default', allocation: { id: plant.id } });
    expect(await actions(t)).toEqual(expect.arrayContaining(['pay.tax_allocation.created']));
  });
});

describe('the Processing Registry', () => {
  it('declares the tax facts and the employer records', () => {
    expect(taxPrivacy.length).toBeGreaterThan(0);
    expect(employerPrivacy.length).toBeGreaterThan(0);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/pay/tax-records',
  route: taxRecordsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    return { method: 'GET', query: { legalEntityId: legalEntityId! } };
  },
});
