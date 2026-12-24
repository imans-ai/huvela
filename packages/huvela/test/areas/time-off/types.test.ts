/**
 * Absence Types through the `time-off` entry point (ADR 0032): the types a Legal Entity offers come
 * from its Country Pack (with the dataset pin) and from the Organization; the Organization saves
 * its own types, effective-dated and checked by the pack, and the manager visibility of a pack
 * type, never below the core floor of the health categories. The pack's types are the Official
 * Items of the Catalog kind `time-off.absence_type`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { absence, absenceTypes, recordAbsence, resolveAbsenceType, saveAbsenceType, saveTimeOffReachSettings, timeOffReachSettings } from '../../../server/areas/time-off';
import type { AbsenceTypeAttributes } from '../../../server/areas/time-off/ports';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { catalogItems } from '../../../server/kernel/catalog';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';

const d = (text: string) => LocalDate.parse(text);
let t: TestContext;
let brazil: Id;
let portugal: Id;

const attributes: AbsenceTypeAttributes = {
  category: 'other',
  unit: 'calendar_days',
  requestMode: 'notification',
  evidence: 'none',
  evidenceDocumentType: null,
  evidenceDeliveryDays: null,
  partialDays: false,
  openEnd: false,
  managerVisibility: 'category',
  protected: false,
};
const paid = { pay: 'paid' as const, paidFraction: null, countsAsService: true };

async function rejects(act: Promise<unknown>, code: string, key?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (key) expect(JSON.stringify(error instanceof HuvelaError ? { key: error.i18nKey, details: error.details } : null)).toContain(key);
}

beforeAll(async () => {
  t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.time_off.view', 'huvela.time_off.manage'] });
  brazil = (await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot('time-off-types-test'), 1),
    legalName: 'Empresa de Teste dos Tipos Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  })).id;
  [portugal] = await testLegalEntities(t, 1) as [Id];
});

describe('the types a Legal Entity offers', () => {
  it('lists the Brazilian statutory types with the dataset pin', async () => {
    const view = await absenceTypes(t.ctx, { legalEntityId: brazil });
    expect(view).toMatchObject({ pack: 'br', recordsOnly: false, packTypesUnavailable: false, on: '2026-11-14' });
    const sickness = view.types.find(type => type.code === 'br.sickness');
    expect(sickness).toMatchObject({ source: 'pack', pack: 'br', attributes: { category: 'sickness', managerVisibility: 'dates_only' }, pin: expect.objectContaining({ key: 'time-off.absence-types' }) });
  });

  it('lists the generic pack\'s starter types as records only', async () => {
    const view = await absenceTypes(t.ctx, { legalEntityId: portugal });
    expect(view).toMatchObject({ pack: 'generic', recordsOnly: true });
    expect(view.types.map(type => type.code)).toContain('generic.annual_leave');
    expect(view.types.every(type => type.pin === null && type.legalSource === null)).toBe(true);
  });

  it('are the Official Items of the Catalog kind', async () => {
    const items = await catalogItems(t.ctx, { kind: 'time-off.absence_type', legalEntityId: brazil });
    expect(items.items).toContainEqual(expect.objectContaining({ code: 'br.vacation', labelKey: 'huvela.pack.br.time_off.types.vacation' }));
  });
});

it('versions and audits reporting limits, and keeps them within the Organization', async () => {
  const other = await createTestContext({ permissions: 'all' });
  const viewer = await t.asUser({ id: 'reach-viewer' }, { permissions: ['huvela.time_off.view'] });
  const defaults = { workerDays: 30, managerDays: 3, version: 0 };
  const input = { workerDays: 21, managerDays: 2 };
  expect(await timeOffReachSettings(t.ctx, {})).toEqual(defaults);
  await rejects(saveTimeOffReachSettings(viewer.ctx, input, { expectedVersion: 0 }), 'no_permission');
  await expectAuditEvent(t, { action: 'time-off.reach_setting.saved', subject: { kind: 'time_off_reach_setting' } },
    () => saveTimeOffReachSettings(t.ctx, input, { expectedVersion: 0 }));
  await rejects(saveTimeOffReachSettings(t.ctx, input, { expectedVersion: 0 }), 'version_conflict');
  expect(await timeOffReachSettings(t.ctx, {})).toEqual({ ...input, version: 1 });
  expect(await timeOffReachSettings(other.ctx, {})).toEqual(defaults);
});

describe('saving an Organization type', () => {
  it('needs huvela.time_off.configure', async () => {
    const viewer = await t.asUser({ id: 'types-viewer' }, { permissions: ['huvela.time_off.view'] });
    await rejects(saveAbsenceType(viewer.ctx, { code: 'blood_drive', legalEntityId: brazil, from: d('2026-01-01'), labels: { 'pt-BR': 'Campanha de doação' }, attributes, effects: paid }), 'no_permission');
  });

  it('is checked by the pack: names and effects are required, a health category stays statutory', async () => {
    await rejects(saveAbsenceType(t.ctx, { code: 'no_names', legalEntityId: brazil, from: d('2026-01-01'), attributes, effects: paid }), 'invalid_input', 'labels_required');
    await rejects(saveAbsenceType(t.ctx, { code: 'no_effects', legalEntityId: brazil, from: d('2026-01-01'), labels: { 'pt-BR': 'Sem efeitos' }, attributes }), 'invalid_input', 'effects_required');
    await rejects(saveAbsenceType(t.ctx, {
      code: 'company_sick_day', legalEntityId: brazil, from: d('2026-01-01'), labels: { 'pt-BR': 'Dia de saúde' }, attributes: { ...attributes, category: 'sickness' }, effects: paid,
    }), 'invalid_input', 'health_type_is_statutory');
  });

  it('is offered from its date, records absences with its declared effects, and changes by version', async () => {
    const saved = await expectAuditEvent(t, { action: 'time-off.absence_type.saved', subject: { kind: 'time_off_absence_type' } },
      () => saveAbsenceType(t.ctx, { code: 'birthday_off', legalEntityId: brazil, from: d('2026-01-01'), labels: { 'pt-BR': 'Folga de aniversário', 'en': 'Birthday day off' }, attributes, effects: paid }));
    expect(saved).toEqual({ code: 'birthday_off', source: 'organization', version: 1 });
    const offered = await absenceTypes(t.ctx, { legalEntityId: brazil });
    expect(offered.types.find(type => type.code === 'birthday_off')).toMatchObject({ source: 'organization', labels: { 'pt-br': 'Folga de aniversário' } });

    const relationshipId = t.people.addRelationship({ name: 'Pessoa dos Tipos', legalEntityId: brazil, start: d('2024-01-02') }).relationshipId;
    const recorded = await recordAbsence(t.ctx, { relationshipId, typeCode: 'birthday_off', startsOn: d('2026-12-04'), endsOn: d('2026-12-04') });
    const detail = await absence(t.ctx, { absenceId: recorded.id });
    expect(detail.type).toMatchObject({ code: 'birthday_off', labels: { 'pt-br': 'Folga de aniversário' } });
    expect(detail.segments[0]!.treatment).toMatchObject({ payer: 'employer', basisKey: 'huvela.pack.br.time_off.treatment.organization_paid' });

    await saveAbsenceType(t.ctx, { code: 'birthday_off', legalEntityId: brazil, from: d('2027-01-01'), attributes: { ...attributes, managerVisibility: 'dates_only' }, effects: paid }, { expectedVersion: 1 });
    expect((await resolveAbsenceType(t.ctx, { code: 'birthday_off', legalEntityId: brazil, on: d('2026-12-31') })).attributes.managerVisibility).toBe('category');
    expect((await resolveAbsenceType(t.ctx, { code: 'birthday_off', legalEntityId: brazil, on: d('2027-01-01') })).attributes.managerVisibility).toBe('dates_only');
    await rejects(saveAbsenceType(t.ctx, { code: 'birthday_off', legalEntityId: brazil, from: d('2027-06-01'), attributes, effects: paid }, { expectedVersion: 1 }), 'version_conflict');
    await rejects(resolveAbsenceType(t.ctx, { code: 'birthday_off', legalEntityId: brazil, on: d('2025-12-31') }), 'not_found', 'type_not_found');
  });
});

describe('the manager visibility of a pack type', () => {
  it('may be changed by the Organization, never below the floor of a health category', async () => {
    await saveAbsenceType(t.ctx, { code: 'br.marriage', legalEntityId: brazil, from: d('2026-01-01'), attributes: { ...attributes, managerVisibility: 'dates_only' } });
    expect(await resolveAbsenceType(t.ctx, { code: 'br.marriage', legalEntityId: brazil, on: d('2026-06-01') })).toMatchObject({ source: 'pack', attributes: { managerVisibility: 'dates_only', category: 'other' } });
    await saveAbsenceType(t.ctx, { code: 'br.sickness', legalEntityId: brazil, from: d('2026-01-01'), attributes: { ...attributes, managerVisibility: 'category' } });
    expect(await resolveAbsenceType(t.ctx, { code: 'br.sickness', legalEntityId: brazil, on: d('2026-06-01') })).toMatchObject({ attributes: { managerVisibility: 'dates_only', category: 'sickness' } });
  });
});
