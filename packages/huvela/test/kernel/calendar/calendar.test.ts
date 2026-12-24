/**
 * The calendar module through its entry point: calendars of an Establishment, a Legal Entity and a
 * relationship; readings with their versions, warnings and the typed stale result; the commands
 * with their typed errors, audit events and a version conflict; the migration on the in-memory
 * database; the routes and their access cases; the demo seed.
 */
import { describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { loadDemo } from '../../../server/demo/runner';
import {
  addBusinessDays, addCalendarDay, calendarOfEstablishment, calendarOfLegalEntity, calendarOfRelationship, calendarYear, deadline, isBusinessDay,
  removeCalendarDay,
} from '../../../server/kernel/calendar';
import { demo } from '../../../server/kernel/calendar/demo';
import { createEstablishment, createLegalEntity, listEstablishments } from '../../../server/kernel/structure';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { br } from '../../../server/packs/br';
import addDayRoute from '../../../server/api/huvela/ui/calendar/days.post';
import removeDayRoute from '../../../server/api/huvela/ui/calendar/days/[id].delete';
import yearRoute from '../../../server/api/huvela/ui/calendar/year.get';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('calendar-test:alpha');

async function structure(t: TestContext) {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Calendário Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const saoPaulo = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Sede São Paulo', subdivision: 'SP',
  });
  const manaus = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 2), openedOn: day('2020-01-01'), name: 'Fábrica Manaus', subdivision: 'AM',
    timeZone: TimeZone.parse('America/Manaus'),
  });
  const lisbon = await createLegalEntity(t.ctx, {
    country: 'PT', taxId: '500000001', legalName: 'Alfa Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon'),
  });
  const lisbonOffice = await createEstablishment(t.ctx, {
    legalEntityId: lisbon.id, registrationNumber: '500000001', openedOn: day('2020-01-01'), name: 'Escritório Lisboa', subdivision: 'Lisboa',
  });
  return { entity, saoPaulo, manaus, lisbon, lisbonOffice };
}

describe('calendars and their holidays', () => {
  it('gives an Establishment the national holidays and its state\'s, each with its source, and says municipal ones are unknown', async () => {
    const t = await createTestContext();
    const { saoPaulo, manaus } = await structure(t);
    const view = await calendarYear(t.ctx, { establishmentId: saoPaulo.id, year: 2026 });
    expect(view).toMatchObject({
      status: 'found',
      pack: 'br',
      calendar: { establishment: { id: saoPaulo.id, name: 'Sede São Paulo' }, jurisdiction: { subdivision: 'SP' } },
      coverage: { national: 'pack', subdivision: 'pack', municipal: 'unknown' },
    });
    if (view.status !== 'found') return;
    expect(view.holidays).toHaveLength(11);
    expect(view.holidays.find(holiday => holiday.date === '2026-07-09')).toMatchObject({
      scope: 'subdivision', origin: 'pack', name: { key: 'huvela.pack.br.calendar.holidays.revolucao_constitucionalista' }, source: expect.stringContaining('9.497/1997'),
    });
    expect(view.versions.map(pin => `${pin.pack} ${pin.release} ${pin.key} ${pin.version}`)).toEqual([`br ${br.release} calendar.day-kinds 2026.1`, `br ${br.release} calendar.holidays 2026.1`]);
    // The year grid draws the weekly rest days of each day kind from the pack.
    expect(view.dayKinds.labour).toMatchObject({ restDays: [7], source: expect.stringContaining('605/1949') });
    expect(view.dayKinds.banking.restDays).toEqual([6, 7]);
    const amazonas = await calendarYear(t.ctx, { establishmentId: manaus.id, year: 2026 });
    if (amazonas.status !== 'found') throw new Error('expected found');
    expect(amazonas.holidays.find(holiday => holiday.date === '2026-09-05')).toMatchObject({ unconfirmed: expect.any(String) });
    expect(amazonas.holidays.some(holiday => holiday.date === '2026-07-09')).toBe(false);
  });

  it('gives a Legal Entity the national holidays only, and a generic-pack country only the Organization\'s days', async () => {
    const t = await createTestContext();
    const { entity, lisbon } = await structure(t);
    const national = await calendarYear(t.ctx, { legalEntityId: entity.id, year: 2026 });
    expect(national).toMatchObject({ status: 'found', coverage: { national: 'pack', subdivision: 'not_applicable', municipal: 'not_applicable' } });
    const portugal = await calendarYear(t.ctx, { legalEntityId: lisbon.id, year: 2026 });
    expect(portugal).toMatchObject({ status: 'found', pack: 'generic', holidays: [], coverage: { national: 'unknown' } });
  });

  it('answers the typed stale result for a year past the datasets\' coverage', async () => {
    const t = await createTestContext();
    const { saoPaulo } = await structure(t);
    expect(await calendarYear(t.ctx, { establishmentId: saoPaulo.id, year: 2028 })).toMatchObject({
      status: 'stale_dataset', key: 'calendar.holidays', pack: 'br', release: br.release, coverageUntil: '2027-12-31',
    });
  });
});

describe('readings', () => {
  it('counts business days by day kind, passing an employer-observed day and Christmas, with the Organization days used', async () => {
    const t = await createTestContext();
    const { entity, saoPaulo } = await structure(t);
    const observed = await addCalendarDay(t.ctx, { legalEntityId: entity.id, date: day('2026-12-24'), kind: 'employer_observed', label: 'Company day off' });
    const calendar = await calendarOfEstablishment(t.ctx, { establishmentId: saoPaulo.id });
    const labour = await deadline(t.ctx, { calendar, anchor: day('2026-12-23'), rule: { kind: 'relative', amount: 1, unit: 'business_days', direction: 'after', dayKind: 'labour' } });
    expect(labour).toMatchObject({ status: 'found', date: '2026-12-26', organizationDays: [observed.id], warnings: [{ year: 2026, level: 'municipal' }] });
    if (labour.status !== 'found') return;
    expect(labour.explanation.skipped.map(facts => facts.date)).toEqual(['2026-12-24', '2026-12-25']);
    expect(labour.versions.map(pin => pin.key)).toEqual(['calendar.day-kinds', 'calendar.holidays']);
    const banking = await addBusinessDays(t.ctx, { calendar, from: day('2026-12-23'), days: 1, dayKind: 'banking' });
    expect(banking).toMatchObject({ status: 'found', date: '2026-12-24', skipped: [] });
  });

  it('tells whether a day is a business day and why not', async () => {
    const t = await createTestContext();
    const { lisbonOffice } = await structure(t);
    const calendar = await calendarOfEstablishment(t.ctx, { establishmentId: lisbonOffice.id });
    expect(await isBusinessDay(t.ctx, { calendar, date: day('2026-06-10'), dayKind: 'labour' })).toMatchObject({
      status: 'found', business: true, warnings: [{ level: 'national' }, { level: 'subdivision' }, { level: 'municipal' }],
    });
    await addCalendarDay(t.ctx, { establishmentId: lisbonOffice.id, date: day('2026-06-10'), kind: 'public_holiday', label: 'Dia de Portugal' });
    expect(await isBusinessDay(t.ctx, { calendar, date: day('2026-06-10'), dayKind: 'labour' })).toMatchObject({
      status: 'found', business: false, reasons: [{ kind: 'holiday', holiday: { origin: 'organization', name: { text: 'Dia de Portugal' } } }], warnings: [],
    });
    expect(await isBusinessDay(t.ctx, { calendar, date: day('2026-06-13'), dayKind: 'labour' })).toMatchObject({ business: false, reasons: [{ kind: 'rest_day', dayOfWeek: 6 }] });
  });

  it('answers stale_dataset when a reading walks past coverage', async () => {
    const t = await createTestContext();
    const { saoPaulo } = await structure(t);
    const calendar = await calendarOfEstablishment(t.ctx, { establishmentId: saoPaulo.id });
    expect(await deadline(t.ctx, { calendar, anchor: day('2027-12-30'), rule: { kind: 'relative', amount: 3, unit: 'business_days', direction: 'after', dayKind: 'banking' } }))
      .toEqual({ status: 'stale_dataset', key: 'calendar.holidays', pack: 'br', release: br.release, coverageUntil: '2027-12-31' });
  });

  it('gives a relationship its Establishment\'s calendar, or its Legal Entity\'s flagged as a fallback', async () => {
    const t = await createTestContext();
    const { entity, manaus } = await structure(t);
    const known = t.people.addRelationship({ name: 'Rita Lopes', legalEntityId: entity.id, start: day('2024-01-02'), establishmentId: manaus.id });
    expect(await calendarOfRelationship(t.ctx, { relationshipId: known.relationshipId, date: day('2026-09-04') })).toMatchObject({
      establishment: { id: manaus.id }, jurisdiction: { subdivision: 'AM' }, timeZone: 'America/Manaus', fallback: false,
    });
    const imported = t.people.addRelationship({ name: 'Davi Matos', legalEntityId: entity.id, start: day('2015-03-02'), establishmentId: manaus.id, workSettingFrom: day('2027-01-01') });
    expect(await calendarOfRelationship(t.ctx, { relationshipId: imported.relationshipId, date: day('2026-09-04') })).toMatchObject({
      establishment: null, legalEntity: { id: entity.id }, fallback: true,
    });
    expect(await calendarOfLegalEntity(t.ctx, { legalEntityId: entity.id })).toMatchObject({ establishment: null, fallback: false });
  });
});

describe('Organization days', () => {
  it('adds a municipal holiday with its audit event and shows it as the Organization\'s, so the municipal level becomes entered', async () => {
    const t = await createTestContext();
    const { entity, saoPaulo } = await structure(t);
    const added = await expectAuditEvent(t, {
      action: 'calendar.calendar_day.added',
      subject: { kind: 'calendar_day' },
    }, () => addCalendarDay(t.ctx, { establishmentId: saoPaulo.id, date: day('2026-01-25'), kind: 'public_holiday', label: ' Aniversário de São Paulo ', source: 'Municipal law' }));
    expect(added).toMatchObject({ legalEntityId: entity.id, establishmentId: saoPaulo.id, label: 'Aniversário de São Paulo', version: 1, removed: false });
    const view = await calendarYear(t.ctx, { establishmentId: saoPaulo.id, year: 2026 });
    expect(view).toMatchObject({ coverage: { municipal: 'organization' } });
    if (view.status !== 'found') return;
    expect(view.holidays.find(holiday => holiday.date === '2026-01-25')).toMatchObject({
      origin: 'organization', scope: 'municipal', source: 'Municipal law', day: { id: added.id, version: 1 },
    });
  });

  it('refuses a duplicate, a holiday the pack already ships, a missing scope and an unknown Establishment', async () => {
    const t = await createTestContext();
    const { entity, saoPaulo, lisbonOffice } = await structure(t);
    const input = { establishmentId: saoPaulo.id, date: day('2026-01-25'), kind: 'public_holiday' as const, label: 'Aniversário' };
    await addCalendarDay(t.ctx, input);
    await expect(addCalendarDay(t.ctx, input)).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.calendar.errors.duplicate_day' });
    await expect(addCalendarDay(t.ctx, { ...input, date: day('2026-07-09') })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.calendar.errors.already_a_pack_holiday' });
    await expect(addCalendarDay(t.ctx, { date: day('2026-03-03'), kind: 'employer_observed', label: 'Day' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.calendar.errors.scope_required' });
    await expect(addCalendarDay(t.ctx, { ...input, establishmentId: lisbonOffice.id, legalEntityId: entity.id })).rejects.toMatchObject({ i18nKey: 'huvela.calendar.errors.establishment_of_another_legal_entity' });
    await expect(addCalendarDay(t.ctx, { ...input, establishmentId: entity.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(addCalendarDay(t.ctx, { ...input, label: '  ' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.calendar.errors.label_required' });
  });

  it('removes a day with its audit event, refuses a stale version and a second removal', async () => {
    const t = await createTestContext();
    const { entity } = await structure(t);
    const added = await addCalendarDay(t.ctx, { legalEntityId: entity.id, date: day('2026-12-24'), kind: 'employer_observed', label: 'Company day off' });
    await expect(removeCalendarDay(t.ctx, { id: added.id }, { expectedVersion: 2 })).rejects.toMatchObject({ code: 'version_conflict', details: { expected: 2, current: 1 } });
    const removed = await expectAuditEvent(t, {
      action: 'calendar.calendar_day.removed',
      subject: { kind: 'calendar_day', id: added.id },
    }, () => removeCalendarDay(t.ctx, { id: added.id }, { expectedVersion: 1 }));
    expect(removed).toMatchObject({ removed: true, version: 2 });
    await expect(removeCalendarDay(t.ctx, { id: added.id }, { expectedVersion: 2 })).rejects.toMatchObject({ i18nKey: 'huvela.calendar.errors.already_removed' });
    const view = await calendarYear(t.ctx, { legalEntityId: entity.id, year: 2026 });
    expect(view.status === 'found' && view.holidays.some(holiday => holiday.origin === 'organization')).toBe(false);
  });

  it('never shows a day to another Organization', async () => {
    const t = await createTestContext();
    const { entity } = await structure(t);
    const added = await addCalendarDay(t.ctx, { legalEntityId: entity.id, date: day('2026-12-24'), kind: 'employer_observed', label: 'Company day off' });
    const other = await t.otherOrganization();
    await expect(removeCalendarDay(other.ctx, { id: added.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('routes', () => {
  it('reads a year, adds and removes a day', async () => {
    const t = await createTestContext({ permissions: ['huvela.calendar.view', 'huvela.calendar.manage'] });
    const { saoPaulo } = await structure(t);
    const year = await t.request(yearRoute, { method: 'GET', query: { establishmentId: saoPaulo.id, year: '2027' } });
    expect(year).toMatchObject({ status: 200, body: { status: 'found', year: 2027 } });
    const added = await t.request(addDayRoute, {
      method: 'POST', body: { establishmentId: saoPaulo.id, date: '2027-01-25', kind: 'public_holiday', label: 'Aniversário' }, headers: { 'idempotency-key': 'k1' },
    });
    expect(added).toMatchObject({ status: 201, body: { version: 1 } });
    const id = (added.body as { id: string }).id;
    expect(await t.request(removeDayRoute, { method: 'DELETE', params: { id }, headers: { 'if-match': '"7"' } })).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    expect(await t.request(removeDayRoute, { method: 'DELETE', params: { id }, headers: { 'if-match': '"1"' } })).toMatchObject({ status: 200, body: { removed: true } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/calendar/year',
  route: yearRoute,
  arrange: async (t) => {
    const { saoPaulo } = await structure(t);
    return { query: { establishmentId: saoPaulo.id, year: '2026' } };
  },
});

describeAccessCases({
  name: 'DELETE /api/huvela/ui/calendar/days/[id]',
  route: removeDayRoute,
  arrange: async (t) => {
    const { entity } = await structure(t);
    const added = await addCalendarDay(t.ctx, { legalEntityId: entity.id, date: day('2026-12-24'), kind: 'employer_observed', label: 'Day off' });
    return { params: { id: added.id } };
  },
});

describe('migration and demo', () => {
  it('seeds a municipal holiday for each Brazilian Establishment, an employer-observed day and Lisbon\'s holidays', async () => {
    const t = await createTestContext();
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'calendar', demo }] });
    const sites = await listEstablishments(t.ctx, {});
    for (const site of sites) {
      const view = await calendarYear(t.ctx, { establishmentId: site.id, year: 2026 });
      expect(view.status).toBe('found');
      if (view.status !== 'found') continue;
      const own = view.holidays.filter(holiday => holiday.origin === 'organization' && holiday.scope === 'municipal');
      expect(own.length, site.attributes?.name).toBe(1);
      expect(view.coverage.municipal).toBe('organization');
    }
    const lisbon = sites.find(site => site.country === 'PT')!;
    const portugal = await calendarYear(t.ctx, { establishmentId: lisbon.id, year: 2026 });
    expect(portugal.status === 'found' && portugal.holidays.filter(holiday => holiday.scope === 'national')).toHaveLength(13);
    const industria = sites.find(site => site.attributes?.name === 'Sede São Paulo')!;
    const observed = await calendarYear(t.ctx, { legalEntityId: industria.legalEntityId, year: 2026 });
    expect(observed.status === 'found' && observed.holidays.some(holiday => holiday.scope === 'employer')).toBe(true);
    // Taruvel Logística's founding day off and its Dia do Motorista, moved from Saturday 25 July 2026 to Monday 27.
    const curitiba = sites.find(site => site.country === 'BR' && site.legalEntityId !== industria.legalEntityId)!;
    const logistica = await calendarYear(t.ctx, { legalEntityId: curitiba.legalEntityId, year: 2026 });
    if (logistica.status !== 'found') throw new Error('expected found');
    const ownDays = logistica.holidays.filter(holiday => holiday.scope === 'employer').map(holiday => holiday.date);
    expect(ownDays).toEqual(['2026-03-16', '2026-07-27']);
    expect(logistica.holidays.find(holiday => holiday.date === '2026-07-27')).toMatchObject({ origin: 'organization', source: expect.stringContaining('fictício') });
  });
});
