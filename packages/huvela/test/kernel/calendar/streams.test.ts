/**
 * What the calendar module reports when an Organization day changes (ADR 0044),
 * through its entry point: each add and remove reports its date to the Watched Stream
 * `calendar.day`, so a Period Lock watching the calendar gets a Period Impact and a lock on another
 * calendar does not; each also publishes `calendar.day.changed.v1`.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import {
  type Calendar, addCalendarDay, calendarDayChanged, calendarDayStream, calendarOfEstablishment, calendarOfLegalEntity, calendarWatches,
  removeCalendarDay,
} from '../../../server/kernel/calendar';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ROOT = fictionalCnpjRoot('calendar-streams-test:alpha');
const sheets = definePeriodOwner({ owner: 'test-sheets', reopenPermission: 'huvela.test_sheets.reopen' });

async function structure(t: TestContext) {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Calendário Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const saoPaulo = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Sede São Paulo', subdivision: 'SP',
  });
  const campinas = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 2), openedOn: day('2020-01-01'), name: 'Filial Campinas', subdivision: 'SP',
  });
  return { entity, saoPaulo, campinas };
}

/** January 2027 closed on a calendar, as a Time Sheet owner would close it. */
async function closedJanuary(t: TestContext, calendar: Calendar, key: string) {
  return sheets.lock(t.ctx, {
    kind: 'time_sheet', from: day('2027-01-01'), to: day('2027-02-01'), artifact: { kind: 'test_sheet', id: deterministicId('calendar-streams-test', key) }, uses: [],
    watches: calendarWatches(calendar),
  });
}

async function setup() {
  const t = await createTestContext();
  const places = await structure(t);
  const calendars = {
    saoPaulo: await calendarOfEstablishment(t.ctx, { establishmentId: places.saoPaulo.id, on: day('2027-01-01') }),
    campinas: await calendarOfEstablishment(t.ctx, { establishmentId: places.campinas.id, on: day('2027-01-01') }),
    entity: await calendarOfLegalEntity(t.ctx, { legalEntityId: places.entity.id }),
  };
  const locks = {
    saoPaulo: await closedJanuary(t, calendars.saoPaulo, 'sao-paulo'),
    campinas: await closedJanuary(t, calendars.campinas, 'campinas'),
    entity: await closedJanuary(t, calendars.entity, 'entity'),
  };
  const impactsOf = (lock: { id: Id }) => sheets.impacts(t.ctx, { lockId: lock.id });
  return { t, ...places, calendars, locks, impactsOf };
}

async function dayEvents(t: TestContext) {
  const rows = await t.db.select({ data: outboxEvent.data }).from(outboxEvent)
    .where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, calendarDayChanged.type)));
  return rows.map(row => row.data);
}

describe('the watches of a calendar', () => {
  it('are the Legal Entity, and the Establishment for an Establishment\'s calendar', async () => {
    const { calendars, entity, saoPaulo } = await setup();
    expect(calendarWatches(calendars.saoPaulo)).toEqual([
      { stream: 'calendar.day', subjectId: entity.id },
      { stream: 'calendar.day', subjectId: saoPaulo.id },
    ]);
    expect(calendarWatches(calendars.entity)).toEqual([{ stream: calendarDayStream.name, subjectId: entity.id }]);
  });
});

describe('reporting Organization day writes', () => {
  it('gives a lock on an Establishment\'s calendar one impact for a day added there, and none to another calendar', async () => {
    const { t, saoPaulo, locks, impactsOf } = await setup();
    const added = await addCalendarDay(t.ctx, { establishmentId: saoPaulo.id, date: day('2027-01-25'), kind: 'public_holiday', label: 'Aniversário de São Paulo' });
    expect(await impactsOf(locks.saoPaulo)).toEqual([expect.objectContaining({
      stream: 'calendar.day',
      timeline: null,
      write: 'report',
      subjectId: saoPaulo.id,
      touched: { from: '2027-01-25', to: '2027-01-26' },
      cause: { kind: 'calendar_day', id: added.id },
      resolution: null,
    })]);
    expect(await impactsOf(locks.campinas)).toEqual([]);
    expect(await impactsOf(locks.entity)).toEqual([]);
  });

  it('gives every calendar of the Legal Entity an impact for a day added on the whole Legal Entity', async () => {
    const { t, entity, locks, impactsOf } = await setup();
    await addCalendarDay(t.ctx, { legalEntityId: entity.id, date: day('2027-01-02'), kind: 'employer_observed', label: 'Ponte de Ano Novo' });
    for (const lock of [locks.saoPaulo, locks.campinas, locks.entity]) {
      expect(await impactsOf(lock)).toEqual([expect.objectContaining({ subjectId: entity.id, touched: { from: '2027-01-02', to: '2027-01-03' } })]);
    }
  });

  it('reports a removal as one more write of the same date', async () => {
    const { t, saoPaulo, locks, impactsOf } = await setup();
    const added = await addCalendarDay(t.ctx, { establishmentId: saoPaulo.id, date: day('2027-01-25'), kind: 'public_holiday', label: 'Aniversário de São Paulo' });
    await removeCalendarDay(t.ctx, { id: added.id }, { expectedVersion: 1 });
    const impacts = await impactsOf(locks.saoPaulo);
    expect(impacts).toHaveLength(2);
    expect(impacts.map(impact => impact.touched)).toEqual([{ from: '2027-01-25', to: '2027-01-26' }, { from: '2027-01-25', to: '2027-01-26' }]);
    expect(await impactsOf(locks.campinas)).toEqual([]);
  });

  it('reports a change of date, a removal and an add, as one write per date range', async () => {
    const { t, campinas, locks, impactsOf } = await setup();
    const first = await addCalendarDay(t.ctx, { establishmentId: campinas.id, date: day('2027-01-14'), kind: 'employer_observed', label: 'Dia da filial' });
    await removeCalendarDay(t.ctx, { id: first.id }, { expectedVersion: 1 });
    await addCalendarDay(t.ctx, { establishmentId: campinas.id, date: day('2027-01-21'), kind: 'employer_observed', label: 'Dia da filial' });
    const touched = (await impactsOf(locks.campinas)).map(impact => impact.touched.from);
    expect(touched.sort()).toEqual(['2027-01-14', '2027-01-14', '2027-01-21']);
    expect(await impactsOf(locks.saoPaulo)).toEqual([]);
  });

  it('raises nothing for a date outside the locked period', async () => {
    const { t, saoPaulo, locks, impactsOf } = await setup();
    await addCalendarDay(t.ctx, { establishmentId: saoPaulo.id, date: day('2027-02-15'), kind: 'employer_observed', label: 'Carnaval na sede' });
    expect(await impactsOf(locks.saoPaulo)).toEqual([]);
  });

  it('publishes calendar.day.changed.v1 for each add and remove, and nothing for a refused write', async () => {
    const { t, entity, saoPaulo } = await setup();
    const added = await addCalendarDay(t.ctx, { establishmentId: saoPaulo.id, date: day('2027-01-25'), kind: 'public_holiday', label: 'Aniversário de São Paulo' });
    await expect(addCalendarDay(t.ctx, { establishmentId: saoPaulo.id, date: day('2027-01-25'), kind: 'public_holiday', label: 'Aniversário' }))
      .rejects.toMatchObject({ i18nKey: 'huvela.calendar.errors.duplicate_day' });
    await removeCalendarDay(t.ctx, { id: added.id }, { expectedVersion: 1 });
    const base = { dayId: added.id, legalEntityId: entity.id, establishmentId: saoPaulo.id, from: '2027-01-25', to: '2027-01-26' };
    expect(await dayEvents(t)).toEqual(expect.arrayContaining([{ ...base, change: 'added' }, { ...base, change: 'removed' }]));
    expect(await dayEvents(t)).toHaveLength(2);
  });
});
