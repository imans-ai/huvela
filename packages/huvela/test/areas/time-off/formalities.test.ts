/**
 * The formalities group of the `time-off` area through its entry point (ADR 0034): each Absence's
 * Formalities are listed from the `br` pack with due dates counted on the relationship's calendar,
 * completed locally with evidence or by the area that registered a completer, reopened as
 * `needs_rework` when a completed filing's fingerprint changes, and made `not_applicable` when the
 * pack no longer lists them; they feed the agenda as the `time_off` family; `reportableLeaves`
 * tells the obligations area which leaves need filing.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  changeAbsence, completeFormality, completeFormalityAuthoritatively, formalitiesOfAbsence, formalityWorklist, recordAbsence, reportableLeaves, waiveFormality,
} from '../../../server/areas/time-off';
import { registerFormalityCompleter } from '../../../server/areas/time-off/ports';
import { timeOffFormality } from '../../../server/areas/time-off/schema';
import { completeVacationFormality } from '../../../server/composition/payroll/time-off';
import { newId } from '../../../server/kernel/ids';
import { agendaItems } from '../../../server/kernel/agenda';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import { type TestContext, expectAuditEvent, grantFor, recordTestAuditEvent } from '../../support';
import { type LeavesWorld, day, leavesWorld, settle } from './leaves-world';

const sickness = (w: LeavesWorld, from: string, to: string) =>
  recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.sickness', startsOn: day(from), endsOn: day(to) });

async function stored(t: TestContext, absenceId: string) {
  const rows = await t.db.select().from(timeOffFormality).where(and(eq(timeOffFormality.organizationId, t.organization.id), eq(timeOffFormality.absenceId, absenceId as never)));
  return Object.fromEntries(rows.map(row => [row.code, row]));
}

/** Runs another area's completion inside a command, as its own command would. */
const asOwner = defineCommand('time-off-test.completeAsOwner', async (ctx, work: (ctx: CommandContext) => Promise<unknown>) => {
  await recordTestAuditEvent(ctx);
  return work(ctx);
});

describe('the Formalities of a sickness', () => {
  it('are listed with their due dates when the absence is recorded', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-12-31');
    await settle(w);
    const listed = await formalitiesOfAbsence(w.t.ctx, { absenceId: recorded.id });
    expect(Object.fromEntries(listed.map(item => [item.code, [item.state, item.dueOn, item.responsible]]))).toEqual({
      certificate_received: ['open', '2026-11-20', 'hr'],
      benefit_request: ['open', '2026-12-05', 'hr'],
      benefit_decision: ['open', null, 'hr'],
      return_exam: ['open', '2027-01-01', 'occupational_health'],
      leave_filing: ['open', null, 'obligations'],
    });
    expect(listed.find(item => item.code === 'benefit_request')).toMatchObject({ timing: 'upcoming', dueExplanation: { rule: 'benefit_from:0:calendar:none', anchorDate: '2026-12-05' } });
  });

  it('are completed locally with evidence, and a completed filing needs rework when what it reported changes', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-12-31');
    await settle(w);
    const filing = (await stored(w.t, recorded.id)).leave_filing!;
    await expect(completeFormality(w.t.ctx, { formalityId: filing.id }, { expectedVersion: filing.version }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.time_off.formalities.errors.evidence_required' });
    await expect(completeFormality(w.t.ctx, { formalityId: filing.id, evidenceReference: 'Recibo 1' }, { expectedVersion: filing.version + 3 })).rejects.toMatchObject({ code: 'version_conflict' });
    const done = await expectAuditEvent(w.t, { action: 'time-off.formality.recorded_locally', subject: { kind: 'time_off_formality', id: filing.id } },
      () => completeFormality(w.t.ctx, { formalityId: filing.id, evidenceReference: 'Recibo do escritório 2026/123' }, { expectedVersion: filing.version }));
    expect(done).toMatchObject({ state: 'done', completion: 'recorded_locally' });
    const kept = (await stored(w.t, recorded.id)).leave_filing!;
    expect(kept.fingerprint).toEqual(expect.any(String));

    await changeAbsence(w.t.ctx, { absenceId: recorded.id, endsOn: day('2027-01-10'), expectedEnd: day('2027-01-10') }, { expectedVersion: recorded.version });
    await settle(w);
    const reopened = (await stored(w.t, recorded.id)).leave_filing!;
    expect(reopened).toMatchObject({ state: 'needs_rework', previousFingerprint: kept.fingerprint });
    expect(reopened.fingerprint).toBe(kept.fingerprint);
  });

  it('become not applicable when the pack no longer lists them; a waiver needs its reason', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-12-31');
    await settle(w);
    const certificate = (await stored(w.t, recorded.id)).certificate_received!;
    await expect(waiveFormality(w.t.ctx, { formalityId: certificate.id, reason: ' ' }, { expectedVersion: certificate.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.time_off.formalities.errors.reason_required' });
    expect(await waiveFormality(w.t.ctx, { formalityId: certificate.id, reason: 'Atestado entregue em papel ao gestor' }, { expectedVersion: certificate.version }))
      .toMatchObject({ state: 'waived' });

    await changeAbsence(w.t.ctx, { absenceId: recorded.id, endsOn: day('2026-11-29') }, { expectedVersion: recorded.version });
    await settle(w);
    const after = await stored(w.t, recorded.id);
    expect(Object.fromEntries(Object.entries(after).map(([code, row]) => [code, row.state]))).toEqual({
      certificate_received: 'waived',
      benefit_request: 'not_applicable',
      benefit_decision: 'not_applicable',
      return_exam: 'not_applicable',
      leave_filing: 'open',
    });
  });

  it('are completed authoritatively by the area that registered a completer, and stay told apart from a local record', async () => {
    const w = await leavesWorld();
    const unregister = registerFormalityCompleter({ code: 'return_exam', module: 'occupational-health', labelKey: 'huvela.time_off.formalities.completers.return_exam' });
    try {
      const recorded = await sickness(w, '2026-11-20', '2026-12-31');
      await settle(w);
      const result = await asOwner(w.t.ctx, ctx => completeFormalityAuthoritatively(ctx, { absenceId: recorded.id, code: 'return_exam', evidenceReference: 'exam:ficticio-1' }));
      expect(result).toMatchObject({ state: 'done', completion: 'authoritative' });
      const listed = await formalitiesOfAbsence(w.t.ctx, { absenceId: recorded.id });
      expect(listed.find(item => item.code === 'return_exam')).toMatchObject({ completion: 'authoritative', completedBy: 'occupational-health' });
      await expect(asOwner(w.t.ctx, ctx => completeFormalityAuthoritatively(ctx, { absenceId: recorded.id, code: 'unknown_step', evidenceReference: 'x' })))
        .rejects.toMatchObject({ i18nKey: 'huvela.time_off.formalities.errors.no_completer' });
    }
    finally {
      unregister();
    }
  });

  it('feed the agenda as the time_off family and the worklist, overdue first', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-12-31');
    await settle(w);
    const agenda = await agendaItems(w.t.ctx, { from: day('2026-11-01'), to: day('2027-01-31'), families: ['time_off'] });
    expect(agenda.items.map(item => [item.key.startsWith('time-off.formality:'), item.family, item.authoritative])).toContainEqual([true, 'time_off', true]);
    expect(agenda.items.length).toBe(3);
    const worklist = await formalityWorklist(w.t.ctx, { timing: 'open' });
    expect(worklist.items.map(item => item.absenceId)).toEqual(Array(5).fill(recorded.id));
  });
});

it('completes a vacation payment Formality through the payroll adapter', async () => {
  const w = await leavesWorld();
  const vacation = await recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.vacation', startsOn: day('2026-12-07'), endsOn: day('2026-12-18') });
  await settle(w);
  const evidenceId = newId();
  expect(await asOwner(w.t.ctx, ctx => completeVacationFormality(ctx, { absenceId: vacation.id, kind: 'payment', evidenceId })))
    .toMatchObject({ state: 'done', completion: 'authoritative' });
  expect(await formalitiesOfAbsence(w.t.ctx, { absenceId: vacation.id })).toContainEqual(expect.objectContaining({ code: 'vacation_payment', completedBy: 'payroll', evidenceReference: evidenceId }));
});

describe('reportable leaves', () => {
  it('tell the obligations area which absences of a Legal Entity need filing, with their motive', async () => {
    const w = await leavesWorld();
    const long = await sickness(w, '2026-11-20', '2026-12-31');
    await recordAbsence(w.t.ctx, { relationshipId: w.colleague.relationshipId, typeCode: 'br.bereavement', startsOn: day('2026-11-23'), endsOn: day('2026-11-24') });
    const found = await reportableLeaves(w.t.ctx, { legalEntityId: w.entityId, from: day('2026-11-01'), to: day('2026-12-31') });
    const sick = found.find(item => item.absenceId === long.id);
    expect(sick?.stretches).toEqual([expect.objectContaining({ status: 'required', motiveCode: '03', start: '2026-11-20', dataset: expect.objectContaining({ key: 'time-off.absence-types' }) })]);
    expect(found.flatMap(item => item.stretches).filter(item => item.status === 'not_required')).toHaveLength(1);
  });

  it('leave out what the reader may not see', async () => {
    const w = await leavesWorld();
    await sickness(w, '2026-11-20', '2026-12-31');
    const timeOnly = await w.t.asUser({ id: 'time-only' }, { permissions: 'all' });
    await grantFor(w.t, timeOnly, { capabilities: ['huvela.time_off.view'], dataClasses: ['time', 'directory'] });
    expect(await reportableLeaves(timeOnly.ctx, { legalEntityId: w.entityId, from: day('2026-11-01'), to: day('2026-12-31') })).toEqual([]);
  });
});
