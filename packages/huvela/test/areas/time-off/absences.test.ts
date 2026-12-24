/**
 * The absence core of the `time-off` area through its entry point (ADR 0030, ADR 0032): HR records,
 * changes, interrupts, corrects and cancels Absences of a Brazilian Legal Entity; each write keeps
 * immutable segments with the pack's treatment and the relationship's Absence Timeline; a write
 * into the past carries the preview's token and, over a locked period, needs
 * `huvela.time_off.backdate`; other areas read `awayOn` and `treatmentAt`.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  absence, absenceTimeline, absences, awayOn, cancelAbsence, changeAbsence, correctAbsence, interruptAbsence, previewAbsenceChange, recordAbsence,
  treatmentAt,
} from '../../../server/areas/time-off';
import { cancelForArea, recordForArea, truncateForArea } from '../../../server/areas/time-off/absences/system-writes';
import { timeOffAbsenceSegment } from '../../../server/areas/time-off/schema';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { definePeriodOwner } from '../../../server/kernel/periods';
import { Duration } from '../../../server/kernel/quantities';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, LocalTime, TimeZone, manualClock } from '../../../server/kernel/time';
import { type TestContext, TEST_NOW, createTestContext, expectAuditEvent, expectImmutable, grantFor, recordTestAuditEvent } from '../../support';

const VIEW = 'huvela.time_off.view';
const MANAGE = 'huvela.time_off.manage';
const BACKDATE = 'huvela.time_off.backdate';

const payroll = definePeriodOwner({ owner: 'test-payroll', reopenPermission: 'huvela.test_payroll.reopen' });

const d = (text: string) => LocalDate.parse(text);
const clock = manualClock(TEST_NOW);
let t: TestContext;
let entityId: Id;
let hired = 0;

/** A relationship of the Brazilian Legal Entity since January 2024. */
function hire() {
  hired += 1;
  return t.people.addRelationship({ name: `Pessoa Teste ${hired}`, legalEntityId: entityId, start: d('2024-01-02') }).relationshipId;
}

async function rejects(act: Promise<unknown>, code: string, rule?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (rule) expect(((error as HuvelaError).details as { rule?: string } | undefined)?.rule ?? (error as HuvelaError).i18nKey).toContain(rule);
}

async function eventsOf(subjectId: Id) {
  const rows = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.subjectId, subjectId)));
  return rows.map(row => ({ type: row.type, data: row.data }));
}

/** Runs the area's own write path inside a command, as another group of the area does. */
const write = defineCommand('time-off-test.areaWrite', async (ctx, work: (ctx: CommandContext) => Promise<unknown>) => {
  await recordTestAuditEvent(ctx);
  return work(ctx);
});

const vacation = (relationshipId: Id, from: string, to: string) => ({ relationshipId, typeCode: 'br.vacation', startsOn: d(from), endsOn: d(to) });

beforeAll(async () => {
  t = await createTestContext({ permissions: 'all', clock });
  await grantFor(t, t, { capabilities: [VIEW, MANAGE, BACKDATE] });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot('time-off-absences-test'), 1),
    legalName: 'Empresa de Teste das Ausências Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  entityId = entity.id;
});

describe('recording an absence', () => {
  it('writes its segment with the pack\'s treatment, the Timeline, an audit event and an event of references only', async () => {
    const relationshipId = hire();
    const result = await expectAuditEvent(t, { action: 'time-off.absence.recorded', subject: { kind: 'time_off_absence' }, changed: ['time_off_absence_segment.starts_on'] },
      () => recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-20')));
    expect(result).toMatchObject({ state: 'confirmed', version: 1, startsOn: '2026-12-01', endsOn: '2026-12-20' });

    const detail = await absence(t.ctx, { absenceId: result.id });
    expect(detail.type).toMatchObject({ code: 'br.vacation', labelKey: 'huvela.pack.br.time_off.types.vacation' });
    expect(detail.segments).toHaveLength(1);
    expect(detail.segments[0]).toMatchObject({ kind: 'main', quantity: '20', unit: 'calendar_days', status: 'final' });
    expect(detail.segments[0]!.treatment).toMatchObject({ contractEffect: 'interruption', payer: 'employer', pack: 'br' });
    expect(detail.segments[0]!.treatment!.pins).toEqual([expect.objectContaining({ key: 'time-off.absence-types', pack: 'br' })]);

    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-10') })).toMatchObject({ state: 'known', contractEffect: 'interruption', payer: 'employer', segmentId: detail.segments[0]!.id });
    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2026-11-30') })).toMatchObject({ state: 'known', contractEffect: 'none', payer: null });
    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-21') })).toMatchObject({ state: 'known', contractEffect: 'none' });
    expect(await awayOn(t.ctx, { relationshipIds: [relationshipId], from: d('2026-11-25'), to: d('2026-12-05') })).toEqual([
      expect.objectContaining({ absenceId: result.id, from: '2026-12-01', to: '2026-12-05', coverage: 'full_day', provisional: false, payer: 'employer' }),
    ]);

    const events = await eventsOf(result.id);
    expect(events.map(event => event.type)).toEqual(['time-off.absence.recorded.v1']);
    expect(Object.keys(events[0]!.data).sort()).toEqual(['absenceId', 'legalEntityId', 'relationshipId', 'touchedFrom', 'touchedTo']);
    expect(JSON.stringify(events[0]!.data)).not.toMatch(/vacation|employer/);
  });

  it('splits a sickness into the employer\'s days and a provisional benefit segment', async () => {
    const relationshipId = hire();
    const result = await recordAbsence(t.ctx, { relationshipId, typeCode: 'br.sickness', startsOn: d('2026-12-01'), endsOn: d('2026-12-31') });
    const detail = await absence(t.ctx, { absenceId: result.id });
    expect(detail.segments.map(segment => [segment.kind, segment.startsOn, segment.endsOn, segment.quantity])).toEqual([
      ['employer_paid', '2026-12-01', '2026-12-15', '15'],
      ['benefit_pending', '2026-12-16', '2026-12-31', '16'],
    ]);
    const away = await awayOn(t.ctx, { relationshipIds: [relationshipId], from: d('2026-12-01'), to: d('2026-12-31') });
    expect(away.map(stretch => [stretch.from, stretch.to, stretch.provisional, stretch.payer])).toEqual([
      ['2026-12-01', '2026-12-15', false, 'employer'],
      ['2026-12-16', '2026-12-31', true, 'pending'],
    ]);
  });

  it('records part of a day in hours, which does not make the person away for the day', async () => {
    const relationshipId = hire();
    const result = await recordAbsence(t.ctx, {
      relationshipId, typeCode: 'br.prenatal_appointment', startsOn: d('2026-12-02'), endsOn: d('2026-12-02'), dayPart: 'interval', startTime: LocalTime.parse('09:00'), endTime: LocalTime.parse('11:30'),
    });
    const detail = await absence(t.ctx, { absenceId: result.id });
    expect(detail.segments[0]).toMatchObject({ quantity: '2.5', unit: 'hours', dayPart: 'interval' });
    expect(await awayOn(t.ctx, { relationshipIds: [relationshipId], from: d('2026-12-02'), to: d('2026-12-02') })).toEqual([expect.objectContaining({ coverage: 'partial', startTime: '09:00:00' })]);
    const reading = await absenceTimeline.at(t.ctx, { subjectId: relationshipId, date: d('2026-12-02') });
    expect(reading).toMatchObject({ state: 'known', value: { state: 'partly_away', partialRevision: 1 } });
  });

  it('refuses with a typed error what cannot be recorded', async () => {
    const relationshipId = hire();
    await rejects(recordAbsence(t.ctx, { relationshipId, typeCode: 'br.nothing', startsOn: d('2026-12-01'), endsOn: d('2026-12-02') }), 'not_found', 'type_not_found');
    await rejects(recordAbsence(t.ctx, vacation(relationshipId, '2026-12-05', '2026-12-01')), 'invalid_input', 'end_before_start');
    await rejects(recordAbsence(t.ctx, { relationshipId, typeCode: 'br.vacation', startsOn: d('2026-12-01'), endsOn: null }), 'invalid_input', 'end_required');
    await rejects(recordAbsence(t.ctx, { ...vacation(relationshipId, '2026-12-01', '2026-12-01'), dayPart: 'first_half' }), 'invalid_input', 'partial_not_allowed');
    await rejects(recordAbsence(t.ctx, { ...vacation(relationshipId, '2023-12-01', '2023-12-05'), previewToken: 'x' }), 'invalid_input', 'outside_relationship');
    await rejects(recordAbsence(t.ctx, vacation(deterministicId('time-off-test', 'nobody'), '2026-12-01', '2026-12-05')), 'not_found');
  });
});

describe('collisions', () => {
  it('refuses an overlap, unless HR records it as an interruption with a reason', async () => {
    const relationshipId = hire();
    const running = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-30'));
    const unpaid = { relationshipId, typeCode: 'br.unpaid_leave', startsOn: d('2026-12-10'), endsOn: d('2026-12-12') };
    await rejects(recordAbsence(t.ctx, unpaid), 'domain_rule_violated', 'overlap');
    const recorded = await expectAuditEvent(t, { action: 'time-off.absence.interrupted', subject: { id: running.id }, reason: 'Pedido da pessoa' },
      () => recordAbsence(t.ctx, { ...unpaid, collision: { resolution: 'interrupt', reason: 'Pedido da pessoa' } }));
    const interrupted = await absence(t.ctx, { absenceId: running.id });
    expect(interrupted).toMatchObject({ endsOn: '2026-12-09', interruptedOn: '2026-12-10', version: 2 });
    expect(interrupted.segments[0]).toMatchObject({ endsOn: '2026-12-09', quantity: '9' });
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-11') })).contractEffect).toBe('suspension');
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-20') })).contractEffect).toBe('none');
    expect(recorded.state).toBe('confirmed');
  });

  it('ends a vacation the day before a birth, as the pack answers', async () => {
    const relationshipId = hire();
    const running = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-30'));
    const maternity = await recordAbsence(t.ctx, { relationshipId, typeCode: 'br.maternity', startsOn: d('2026-12-10'), endsOn: d('2027-04-08') });
    expect(await absence(t.ctx, { absenceId: running.id })).toMatchObject({ endsOn: '2026-12-09', interruptedOn: '2026-12-10' });
    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-15') })).toMatchObject({ payer: 'employer_reimbursed' });
    expect((await eventsOf(running.id)).map(event => event.type)).toEqual(['time-off.absence.recorded.v1', 'time-off.absence.changed.v1']);
    expect(maternity.state).toBe('confirmed');
  });

  it('keeps a sickness during vacation as a record only: it is never projected', async () => {
    const relationshipId = hire();
    const running = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-30'));
    const sickness = await recordAbsence(t.ctx, { relationshipId, typeCode: 'br.sickness', startsOn: d('2026-12-10'), endsOn: d('2026-12-12') });
    expect(await absence(t.ctx, { absenceId: sickness.id })).toMatchObject({ evidenceOnly: true, state: 'confirmed' });
    expect(await absence(t.ctx, { absenceId: running.id })).toMatchObject({ endsOn: '2026-12-30', version: 1 });
    const reading = await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-11') });
    const vacationSegment = (await absence(t.ctx, { absenceId: running.id })).segments[0]!;
    expect(reading).toMatchObject({ contractEffect: 'interruption', payer: 'employer', segmentId: vacationSegment.id });
    expect((await awayOn(t.ctx, { relationshipIds: [relationshipId], from: d('2026-12-01'), to: d('2026-12-31') })).map(stretch => stretch.absenceId)).toEqual([running.id]);
    const preview = await previewAbsenceChange(t.ctx, { action: 'record', relationshipId, typeCode: 'br.sickness', startsOn: d('2026-12-20'), endsOn: d('2026-12-21') });
    expect(preview).toMatchObject({ evidenceOnly: true, collisions: [expect.objectContaining({ absenceId: running.id, outcome: 'evidence_only' })] });
  });
});

describe('changing an absence', () => {
  it('extends it with a new segment that supersedes the old one, and a Change on the Timeline', async () => {
    const relationshipId = hire();
    const recorded = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-10'));
    const before = (await absence(t.ctx, { absenceId: recorded.id })).segments[0]!;
    const changed = await expectAuditEvent(t, { action: 'time-off.absence.changed', subject: { id: recorded.id } },
      () => changeAbsence(t.ctx, { absenceId: recorded.id, endsOn: d('2026-12-15') }, { expectedVersion: 1 }));
    expect(changed).toMatchObject({ version: 2, endsOn: '2026-12-15' });
    const detail = await absence(t.ctx, { absenceId: recorded.id });
    expect(detail.segments).toEqual([expect.objectContaining({ supersedes: before.id, endsOn: '2026-12-15', quantity: '15' })]);
    expect(detail.history.map(segment => segment.id)).toEqual([before.id, detail.segments[0]!.id]);
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-14') })).segmentId).toBe(detail.segments[0]!.id);
    expect((await eventsOf(recorded.id)).map(event => event.type)).toContain('time-off.absence.changed.v1');
  });

  it('refuses a stale version', async () => {
    const relationshipId = hire();
    const recorded = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-10'));
    await changeAbsence(t.ctx, { absenceId: recorded.id, endsOn: d('2026-12-12') }, { expectedVersion: 1 });
    await rejects(changeAbsence(t.ctx, { absenceId: recorded.id, endsOn: d('2026-12-14') }, { expectedVersion: 1 }), 'version_conflict');
  });

  it('records the return: the absence ends the day before, and an event says so', async () => {
    const relationshipId = hire();
    const recorded = await recordAbsence(t.ctx, { relationshipId, typeCode: 'br.unpaid_leave', startsOn: d('2026-12-01'), endsOn: null });
    await changeAbsence(t.ctx, { absenceId: recorded.id, actualReturnOn: d('2026-12-20') });
    expect(await absence(t.ctx, { absenceId: recorded.id })).toMatchObject({ endsOn: '2026-12-19', actualReturnOn: '2026-12-20' });
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-20') })).contractEffect).toBe('none');
    const events = await eventsOf(recorded.id);
    expect(events.map(event => event.type)).toContain('time-off.absence.returnRecorded.v1');
    await rejects(changeAbsence(t.ctx, { absenceId: recorded.id, actualReturnOn: d('2026-12-01') }), 'invalid_input', 'return_before_start');
  });

  it('interrupts it from a date, with the cause', async () => {
    const relationshipId = hire();
    const recorded = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-20'));
    await rejects(interruptAbsence(t.ctx, { absenceId: recorded.id, on: d('2026-12-01'), cause: 'Convocação' }), 'invalid_input', 'interrupt_after_start');
    await rejects(interruptAbsence(t.ctx, { absenceId: recorded.id, on: d('2026-12-08'), cause: ' ' }), 'invalid_input', 'cause_required');
    await expectAuditEvent(t, { action: 'time-off.absence.interrupted', subject: { id: recorded.id }, reason: 'Convocação da empresa' },
      () => interruptAbsence(t.ctx, { absenceId: recorded.id, on: d('2026-12-08'), cause: 'Convocação da empresa' }));
    expect(await absence(t.ctx, { absenceId: recorded.id })).toMatchObject({ endsOn: '2026-12-07', interruptedOn: '2026-12-08', interruptionCause: 'Convocação da empresa' });
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-08') })).contractEffect).toBe('none');
  });

  it('corrects a wrong record: new segments, a Correction on the Timeline, and the old belief kept', async () => {
    const relationshipId = hire();
    const recorded = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-10'));
    const old = (await absence(t.ctx, { absenceId: recorded.id })).segments[0]!;
    const believedBefore = clock.now();
    clock.advance(Duration.of({ minutes: 5 }));
    await rejects(correctAbsence(t.ctx, { absenceId: recorded.id, typeCode: 'br.unpaid_leave', reason: ' ' }), 'invalid_input', 'reason_required');
    await expectAuditEvent(t, { action: 'time-off.absence.corrected', subject: { id: recorded.id }, reason: 'Era licença não remunerada' },
      () => correctAbsence(t.ctx, { absenceId: recorded.id, typeCode: 'br.unpaid_leave', reason: 'Era licença não remunerada' }));
    const detail = await absence(t.ctx, { absenceId: recorded.id });
    expect(detail.type?.code).toBe('br.unpaid_leave');
    expect(detail.segments[0]!.id).not.toBe(old.id);
    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-05') })).toMatchObject({ contractEffect: 'suspension', segmentId: detail.segments[0]!.id });
    // The Timeline as it was known before the correction still says vacation.
    expect(await absenceTimeline.at(t.ctx, { subjectId: relationshipId, date: d('2026-12-05'), asKnownAt: believedBefore })).toMatchObject({ value: { state: 'away', segmentId: old.id } });
    expect((await eventsOf(recorded.id)).map(event => event.type)).toContain('time-off.absence.corrected.v1');
  });

  it('cancels it with a reason: the dates are given back and the segments stay as history', async () => {
    const relationshipId = hire();
    const recorded = await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-10'));
    await rejects(cancelAbsence(t.ctx, { absenceId: recorded.id, reason: '' }), 'invalid_input', 'reason_required');
    await expectAuditEvent(t, { action: 'time-off.absence.cancelled', subject: { id: recorded.id }, changed: [{ field: 'time_off_absence.state', from: 'confirmed', to: 'cancelled' }] },
      () => cancelAbsence(t.ctx, { absenceId: recorded.id, reason: 'Viagem desmarcada' }));
    const detail = await absence(t.ctx, { absenceId: recorded.id });
    expect(detail).toMatchObject({ state: 'cancelled', cancelReason: 'Viagem desmarcada', can: { change: false, correct: false, cancel: false } });
    expect(detail.history).toHaveLength(1);
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-05') })).contractEffect).toBe('none');
    expect(await awayOn(t.ctx, { relationshipIds: [relationshipId], from: d('2026-12-01'), to: d('2026-12-31') })).toEqual([]);
    await rejects(changeAbsence(t.ctx, { absenceId: recorded.id, endsOn: d('2026-12-12') }), 'domain_rule_violated', 'absence_closed');
    expect((await absences(t.ctx, { personId: detail.personId })).items).toEqual([]);
    expect((await absences(t.ctx, { personId: detail.personId, state: 'cancelled' })).items.map(row => row.id)).toEqual([recorded.id]);
  });

  it('keeps segments immutable', async () => {
    await expectImmutable(t, timeOffAbsenceSegment);
  });
});

describe('writes into the past', () => {
  it('need the preview\'s token, which goes stale when anything moved', async () => {
    const relationshipId = hire();
    const past = vacation(relationshipId, '2026-11-02', '2026-11-06');
    await rejects(recordAbsence(t.ctx, past), 'invalid_input', 'preview_required');
    const preview = await previewAbsenceChange(t.ctx, { action: 'record', ...past });
    expect(preview).toMatchObject({ retroactive: true, locks: [], needsBackdate: false, allowed: true, touched: { from: '2026-11-02', to: '2026-11-07' } });
    await recordAbsence(t.ctx, vacation(relationshipId, '2026-12-01', '2026-12-05'));
    await rejects(recordAbsence(t.ctx, { ...past, previewToken: preview.token }), 'version_conflict', 'preview_stale');
    const again = await previewAbsenceChange(t.ctx, { action: 'record', ...past });
    const recorded = await recordAbsence(t.ctx, { ...past, previewToken: again.token });
    expect((await treatmentAt(t.ctx, { relationshipId, date: d('2026-11-03') })).segmentId).toBe((await absence(t.ctx, { absenceId: recorded.id })).segments[0]!.id);
    // The Timeline says present from the relationship's start, before the first absence.
    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2024-06-01') })).toMatchObject({ state: 'known', contractEffect: 'none' });
  });

  it('show the locked periods they touch, and need the backdate Permission over one', async () => {
    const relationshipId = hire();
    const reading = await absenceTimeline.at(t.ctx, { subjectId: relationshipId, date: d('2026-10-15') });
    expect(reading.state).toBe('unknown');
    const lock = await payroll.lock(t.ctx, { kind: 'competence', from: d('2026-10-01'), to: d('2026-11-01'), artifact: { kind: 'test_payroll_run', id: deterministicId('time-off-test', relationshipId) }, uses: [reading] });
    const past = vacation(relationshipId, '2026-10-20', '2026-10-24');

    const hr = await t.asUser({ id: 'hr-without-backdate' }, { permissions: [VIEW, MANAGE] });
    await grantFor(t, hr, { capabilities: [VIEW, MANAGE] });
    const seen = await previewAbsenceChange(hr.ctx, { action: 'record', ...past });
    expect(seen).toMatchObject({ retroactive: true, needsBackdate: true, allowed: false, locks: [expect.objectContaining({ lockId: lock.id, owner: 'test-payroll' })] });
    const refused = await recordAbsence(hr.ctx, { ...past, previewToken: seen.token }).then(() => null, (error: unknown) => error);
    expect(HuvelaError.is(refused, 'no_permission')).toBe(true);
    expect((refused as HuvelaError).i18nKey).toBe('huvela.time_off.absences.errors.backdate_required');

    const allowed = await previewAbsenceChange(t.ctx, { action: 'record', ...past });
    expect(allowed).toMatchObject({ needsBackdate: true, allowed: true });
    const recorded = await recordAbsence(t.ctx, { ...past, previewToken: allowed.token });
    expect((await absence(t.ctx, { absenceId: recorded.id })).locks.map(touch => touch.lockId)).toEqual([lock.id]);
    expect((await payroll.impacts(t.ctx, { lockId: lock.id })).length).toBeGreaterThan(0);
  });
});

describe('the area\'s own write path', () => {
  it('records without a preview, refuses a locked period, and truncates or cancels idempotently', async () => {
    const relationshipId = hire();
    const reading = await absenceTimeline.at(t.ctx, { subjectId: relationshipId, date: d('2026-09-15') });
    await payroll.lock(t.ctx, { kind: 'competence', from: d('2026-09-01'), to: d('2026-10-01'), artifact: { kind: 'test_payroll_run', id: deterministicId('time-off-test', `area-${relationshipId}`) }, uses: [reading] });
    await rejects(write(t.ctx, ctx => recordForArea(ctx, { ...vacation(relationshipId, '2026-09-10', '2026-09-12'), origin: 'request' })), 'domain_rule_violated', 'locked_period');
    const row = await write(t.ctx, ctx => recordForArea(ctx, { ...vacation(relationshipId, '2026-11-02', '2026-11-20'), origin: 'request', originRef: deterministicId('time-off-test', 'request-1') })) as { id: Id };
    expect(await absence(t.ctx, { absenceId: row.id })).toMatchObject({ origin: 'request', endsOn: '2026-11-20' });
    const truncated = await write(t.ctx, ctx => truncateForArea(ctx, { absenceId: row.id, lastDay: d('2026-11-15'), reason: 'Desligamento' }));
    expect(truncated).toMatchObject({ endsOn: '2026-11-15' });
    expect(await write(t.ctx, ctx => truncateForArea(ctx, { absenceId: row.id, lastDay: d('2026-11-18'), reason: 'Desligamento' }))).toBeNull();
    expect(await write(t.ctx, ctx => cancelForArea(ctx, { absenceId: row.id, reason: 'Pedido cancelado' }))).toMatchObject({ state: 'cancelled' });
    expect(await write(t.ctx, ctx => cancelForArea(ctx, { absenceId: row.id, reason: 'Pedido cancelado' }))).toBeNull();
  });
});

describe('reads for other areas', () => {
  it('answer unknown before the Timeline knows a relationship, and nothing away', async () => {
    const relationshipId = hire();
    expect(await treatmentAt(t.ctx, { relationshipId, date: d('2026-12-01') })).toMatchObject({ state: 'unknown', contractEffect: 'none' });
    expect(await awayOn(t.ctx, { relationshipIds: [relationshipId], from: d('2026-01-01'), to: d('2026-12-31') })).toEqual([]);
  });
});
