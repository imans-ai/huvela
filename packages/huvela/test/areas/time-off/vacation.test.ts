/**
 * Brazilian vacation through the `time-off` area's entry point (ADR 0031, ADR 0034): the `br` pack
 * replays acquisition periods into lots; HR programs vacation (employer door) and a worker or their
 * manager proposes it (proposal door); the checks stop the programming at their level (`error`
 * refuses, `exception` and `needs_review` need the override and a reason, `warning` passes); the
 * worker's legal choices wait for their Acceptance; the notice is issued; the 13th-salary advance
 * is elected in January; the risk list, the opening state and the termination reading. Not legal
 * advice.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { savePaySchedule } from '../../../server/areas/pay';
import { vacationEvidenceRecorded, vacationRunReference } from '../../../server/areas/payroll';
import { relationshipsIn, requestTermination } from '../../../server/areas/people';
import * as worktime from '../../../server/areas/worktime';
import {
  acceptVacationChoices, cancelProgramming, confirmProgramming, electThirteenthAdvance, formalitiesOfAbsence, issueVacationNotice, myVacation, previewProgramming, programVacation,
  programmingBoard, programmingDetail, programmingWorklist, proposeVacation, reconcile, recordVacationOpening, settlement, thirteenthAdvance, vacationOf, vacationOpening, vacationRisks,
  vacationTerminationCheck, withdrawVacationProposal, draftRequest, myTimeOff,
} from '../../../server/areas/time-off';
import type { LotView, VacationOfView } from '../../../server/areas/time-off';
import { timeOffLotReservation } from '../../../server/areas/time-off/schema';
import { timeOffAbsence } from '../../../server/areas/time-off/absences/schema';
import { decideCase } from '../../../server/kernel/approvals';
import { acceptDocument, acceptanceToShow } from '../../../server/kernel/documents';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { notification } from '../../../server/kernel/notifications/schema';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { publish } from '../../../server/kernel/outbox';
import { listLegalEntities } from '../../../server/kernel/structure';
import { brVacationRules } from '../../../server/packs/br/time-off';
import { type TestContext, expectAuditEvent, grantFor, recordTestAuditEvent, testSubjectKind } from '../../support';
import { approver, decideCaseFor } from './changes-world';
import { MANAGE, type Hired, type World, day, hire, self, settle, world } from './world';

vi.mock('../../../server/composition/journeys/offboarding', () => ({ register: () => {} }));

afterEach(() => {
  vi.clearAllMocks();
});

const PROGRAM = 'huvela.time_off.program';
const VIEW = 'huvela.time_off.view';
const readVacationRun = defineQuery('test.vacationRunReference', vacationRunReference);

/** The lots of a relationship as HR reads them. */
async function lotsOf(w: World, relationshipId: Id): Promise<readonly LotView[]> {
  const view = await vacationOf(w.t.ctx, { relationshipId, lens: 'hr' });
  if (view.status !== 'supported') throw new TypeError('statutory vacation is not computed here');
  return view.lots;
}

/** The lot of a sequence, which must exist. */
async function lot(w: World, relationshipId: Id, sequence: number): Promise<LotView> {
  const found = (await lotsOf(w, relationshipId)).find(item => item.sequence === sequence);
  if (!found) throw new TypeError(`no lot ${sequence}`);
  return found;
}

/** A Brazilian employee hired on 2024-03-04, their lots replayed: 1 overdue, 2 vested until 2027-03-03, 3 accruing. */
async function employee(w: World, input: { managerId?: Id; start?: string } = {}): Promise<Hired> {
  const hired = await hire(w, { legalEntityId: w.brazil, start: input.start ?? '2024-03-04', ...(input.managerId ? { managerId: input.managerId } : {}) });
  await settle(w);
  await reconcile(w.t.ctx, { relationshipId: hired.id });
  return hired;
}

async function refusal(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  if (!(error instanceof HuvelaError)) throw new TypeError(`expected an HuvelaError, got ${String(error)}`);
  return error;
}

const ruleOf = (error: HuvelaError) => (error.details as { rule?: string } | undefined)?.rule;
const checksOf = (error: HuvelaError) => ((error.details as { checks?: { code: string; level: string }[] } | undefined)?.checks ?? []).map(check => [check.code, check.level]);

let w: World;

const addPaySchedule = (w: World) => savePaySchedule(w.t.ctx, {
  legalEntityId: w.brazil, name: 'Folha mensal', frequency: 'monthly', paymentRule: 'day_of_next_month', paymentOffset: 5, activeFrom: day('2024-01-01'),
});

beforeAll(async () => {
  w = await world();
  // HR programs vacation under its own Grant of the area's programming code.
  await grantFor(w.t, w.t, { capabilities: [PROGRAM, 'huvela.documents.manage'] });
  await addPaySchedule(w);
});

describe('the acquisition replay', () => {
  it('lists active workers on the board and risk list even when another relationship with lots has ended', async () => {
    const fixture = await world();
    const active = await employee(fixture);
    const former = await employee(fixture);
    const hr = await approver(fixture, 'vacation-termination-approver');
    const ending = await requestTermination(fixture.t.ctx, { relationshipId: former.id, lastDay: day('2026-11-05'), reasonCode: 'resignation' });
    await decideCaseFor(hr, ending.approvalCaseId!, 'approved');
    // The board must work even before the termination's outbox subscribers have run.
    const scope = { legalEntityId: fixture.brazil, lens: 'hr' } as const;
    const board = await programmingBoard(fixture.t.ctx, { ...scope, from: day('2026-11-01'), to: day('2027-10-31') });
    expect(board.rows.map(row => row.relationshipId)).toEqual([active.id]);
    const risks = await vacationRisks(fixture.t.ctx, scope);
    expect([...new Set(risks.items.map(item => item.relationshipId))]).toEqual([active.id]);
  });

  it('turns a Brazilian employee\'s service into one lot per acquisition period, with what is at risk', async () => {
    const hired = await employee(w);
    const lots = await lotsOf(w, hired.id);
    expect(lots.map(item => [item.sequence, item.regimeCode, item.earnFrom, item.earnTo, item.useBy, item.state, item.earned])).toEqual([
      [1, 'br.clt_vacation', '2024-03-04', '2025-03-03', '2026-03-03', 'vested', 30],
      [2, 'br.clt_vacation', '2025-03-04', '2026-03-03', '2027-03-03', 'vested', 30],
      [3, 'br.clt_vacation', '2026-03-04', '2027-03-03', '2028-03-03', 'accruing', 20],
    ]);
    expect(lots[0]?.risk).toMatchObject({ bucket: 'overdue', overdueSince: '2026-03-04' });
    expect(lots[1]?.cashOut).toEqual({ maxDays: 10, requestBy: '2026-02-16' });
  });

  it('answers unsupported where the Country Pack has no vacation rules, never a computed zero', async () => {
    const lisbon = await hire(w);
    await settle(w);
    const read = await vacationOf(w.t.ctx, { relationshipId: lisbon.id, lens: 'hr' }).then(view => view, (error: unknown) => error);
    if (read instanceof HuvelaError) expect(read.code).toBe('not_found');
    else expect((read as VacationOfView).status).toBe('unsupported');
  });
});

describe('the employer door', () => {
  it('requests a vacation payroll run through the outbox when the programmer has no payroll permission', async () => {
    const fixture = await world();
    await addPaySchedule(fixture);
    const hired = await employee(fixture);
    const second = await lot(fixture, hired.id, 2);
    const programmer = await fixture.t.asUser({ id: 'vacation-programmer' }, { permissions: [PROGRAM, VIEW] });
    await grantFor(fixture.t, programmer, { capabilities: [PROGRAM, VIEW] });
    const result = await programVacation(programmer.ctx, {
      relationshipId: hired.id, lotId: second.id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }],
    });
    expect(result.state).toBe('confirmed');
    const reference = { relationshipId: hired.id, programmingId: result.id };
    expect(await readVacationRun(fixture.t.ctx, reference)).toBeNull();

    await programmer.jobs.run({ name: 'huvela.outbox.drain' });

    expect(await readVacationRun(fixture.t.ctx, reference)).toEqual({ runId: expect.any(String), paymentConfirmed: false });
  });

  it('programs, writes the Absence, issues the notice, publishes the event and audits, when no check is open', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const result = await expectAuditEvent(w.t, { action: 'time-off.vacation_programming.programmed', subject: { kind: 'time_off_vacation_programming' } }, () =>
      programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }] }));
    expect(result).toMatchObject({ state: 'confirmed', issues: [], acceptances: [] });

    const detail = await programmingDetail(w.t.ctx, { id: result.id, lens: 'hr' });
    expect(detail.periods).toEqual([expect.objectContaining({ startsOn: '2027-01-11', endsOn: '2027-02-09', days: 30, lateDays: 0, payBy: '2027-01-09' })]);
    expect(detail.noticeDocumentId).not.toBeNull();
    expect(detail.noticeAcknowledgement).toMatchObject({ state: 'pending' });
    expect(detail.pins.map(pin => pin.key)).toContain('time-off.clt-vacation');

    const [written] = await w.t.db.select().from(timeOffAbsence).where(eq(timeOffAbsence.id, detail.periods[0]!.absenceId!));
    expect(written).toMatchObject({ relationshipId: hired.id, startsOn: '2027-01-11', endsOn: '2027-02-09' });
    const events = await w.t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, w.t.organization.id), eq(outboxEvent.type, 'time-off.vacation.programmed.v1')));
    expect(events.map(event => (event.data as { programmingId: string }).programmingId)).toContain(result.id);
    const told = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'time-off.vacation_programmed')));
    expect(told.length).toBeGreaterThan(0);

    await settle(w);
    expect((await lot(w, hired.id, 2)).available).toBe(0);
    const absenceId = detail.periods[0]!.absenceId!;
    const payment = newId();
    const receipt = newId();
    const send = defineCommand('test.vacationEvidence', async (ctx, data: { kind: 'payment' | 'receipt'; evidenceId: Id }) => {
      const subject = { kind: testSubjectKind, id: data.evidenceId };
      await recordTestAuditEvent(ctx);
      await publish(ctx, vacationEvidenceRecorded, { subject, data: { ...data, relationshipId: hired.id, programmingId: result.id, absenceIds: [absenceId, newId()] } });
    });
    const read = () => formalitiesOfAbsence(w.t.ctx, { absenceId });
    await send(w.t.ctx, { kind: 'payment', evidenceId: payment });
    await settle(w);
    expect(await read()).toContainEqual(expect.objectContaining({ code: 'vacation_payment', completion: 'authoritative', evidenceReference: payment }));
    expect(await read()).not.toContainEqual(expect.objectContaining({ code: 'vacation_receipt', state: 'done' }));
    await send(w.t.ctx, { kind: 'receipt', evidenceId: receipt });
    await send(w.t.ctx, { kind: 'receipt', evidenceId: newId() });
    await settle(w);
    expect(await read()).toContainEqual(expect.objectContaining({ code: 'vacation_receipt', completion: 'authoritative', evidenceReference: receipt }));
  });

  it('refuses a start the two days before a holiday (error), whatever the actor holds', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const error = await refusal(programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods: [{ startsOn: day('2026-12-23'), endsOn: day('2027-01-21') }] }));
    expect(error.code).toBe('domain_rule_violated');
    expect(ruleOf(error)).toBe('review_errors');
    expect(checksOf(error)).toContainEqual(['start_before_holiday', 'error']);
  });

  it('refuses a split under the minima and selling more than a third (errors)', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const error = await refusal(programVacation(w.t.ctx, {
      relationshipId: hired.id,
      lotId: second.id,
      periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-01-14') }, { startsOn: day('2027-02-01'), endsOn: day('2027-02-12') }],
      soldDays: 11,
      soldRequestedOn: day('2026-01-02'),
    }));
    expect(checksOf(error)).toEqual(expect.arrayContaining([['period_too_short', 'error'], ['cash_out_over_limit', 'error']]));
  });

  it('needs the override and a reason for each exception, then asks the worker\'s Acceptance of a short notice', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const periods = [{ startsOn: day('2026-12-01'), endsOn: day('2026-12-30') }];

    const undecided = await refusal(programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods }));
    expect(ruleOf(undecided)).toBe('exceptions_undecided');
    expect(checksOf(undecided)).toEqual([['short_notice', 'exception']]);

    const programmer = await w.t.asUser({ id: 'vacation-programmer' }, { permissions: [VIEW, MANAGE, PROGRAM, 'huvela.documents.manage'] as never });
    await grantFor(w.t, programmer, { capabilities: [VIEW, MANAGE, PROGRAM] });
    const withoutOverride = await refusal(programVacation(programmer.ctx, {
      relationshipId: hired.id, lotId: second.id, periods, exceptions: [{ code: 'short_notice', periodIndex: null, reason: 'Aviso combinado.' }],
    }));
    expect(ruleOf(withoutOverride)).toBe('override_required');

    const asked = await expectAuditEvent(w.t, { action: 'time-off.vacation_programming.programmed' }, () => programVacation(w.t.ctx, {
      relationshipId: hired.id, lotId: second.id, periods, exceptions: [{ code: 'short_notice', periodIndex: null, reason: 'O colaborador pediu para sair em dezembro.' }],
    }));
    expect(asked).toMatchObject({ state: 'awaiting_acceptance', acceptances: ['short_notice'] });
    const detail = await programmingDetail(w.t.ctx, { id: asked.id, lens: 'hr' });
    expect(detail.exceptions).toEqual([expect.objectContaining({ code: 'short_notice', level: 'exception', reason: 'O colaborador pediu para sair em dezembro.' })]);
    expect(detail.choicesAcceptance).toMatchObject({ state: 'pending' });

    // Only the worker can accept; then the programming completes.
    const workerUser = await self(w, hired, 'vacation-short-notice');
    await expect(acceptVacationChoices(workerUser.ctx, { programmingId: asked.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const shown = await acceptanceToShow(workerUser.ctx, { requestId: detail.choicesAcceptanceId! });
    await acceptDocument(workerUser.ctx, { requestId: detail.choicesAcceptanceId!, contentHash: shown.contentHash, confirmed: true });
    const confirmed = await acceptVacationChoices(workerUser.ctx, { programmingId: asked.id });
    expect(confirmed.state).toBe('confirmed');
    expect((await programmingDetail(w.t.ctx, { id: asked.id, lens: 'hr' })).choicesAcceptance).toMatchObject({ state: 'accepted' });
  });

  it('treats an assumed rest day as needs_review, decided like an exception', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    // The composed Worktime provider normally answers from its baseline pattern. Here the
    // schedule is unavailable, so Time Off can only assume the calendar's rest day.
    const pattern = vi.spyOn(worktime, 'workPattern').mockResolvedValue([]);
    const periods = [{ startsOn: day('2027-01-15'), endsOn: day('2027-02-13') }];
    try {
      const review = await previewProgramming(w.t.ctx, { relationshipId: hired.id, lotId: second.id, door: 'employer', periods, lens: 'hr' });
      expect(review.status === 'reviewed' && review.issues.map(issue => [issue.code, issue.level])).toEqual([['start_rest_day_unknown', 'needs_review']]);
      const programmed = await programVacation(w.t.ctx, {
        relationshipId: hired.id, lotId: second.id, periods, exceptions: [{ code: 'start_rest_day_unknown', periodIndex: 0, reason: 'Escala conferida: sábado é dia de trabalho.' }],
      });
      expect(programmed.state).toBe('confirmed');
    }
    finally {
      pattern.mockRestore();
    }
  });

  it('lets a warning pass without a decision', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const review = brVacationRules.implementation.review.bind(brVacationRules.implementation);
    const spy = vi.spyOn(brVacationRules.implementation, 'review').mockImplementation((input) => {
      const reviewed = review(input);
      if (reviewed.status !== 'reviewed') return reviewed;
      return { ...reviewed, issues: [...reviewed.issues, { code: 'payment_lead', level: 'warning', periodIndex: 0, params: {}, reference: 'CLT art. 145' }] };
    });
    try {
      const programmed = await programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }] });
      expect(programmed).toMatchObject({ state: 'confirmed', issues: [expect.objectContaining({ code: 'payment_lead', level: 'warning' })] });
    }
    finally {
      spy.mockRestore();
    }
  });

  it('programs overdue days as an exception and counts the late days', async () => {
    const hired = await employee(w);
    const first = await lot(w, hired.id, 1);
    const programmed = await programVacation(w.t.ctx, {
      relationshipId: hired.id,
      lotId: first.id,
      periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }],
      exceptions: [{ code: 'after_concession_deadline', periodIndex: 0, reason: 'Férias vencidas: programadas assim que possível.' }],
    });
    expect(programmed.issues.map(issue => [issue.code, issue.level])).toEqual([['after_concession_deadline', 'exception']]);
    const detail = await programmingDetail(w.t.ctx, { id: programmed.id, lens: 'hr' });
    expect(detail.periods[0]).toMatchObject({ lateDays: 30 });
  });

  it('cancels a confirmed programming before it starts, letting the days go', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const programmed = await programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }] });
    await settle(w);
    await expect(cancelProgramming(w.t.ctx, { programmingId: programmed.id, reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input' });
    const cancelled = await expectAuditEvent(w.t, { action: 'time-off.vacation_programming.cancelled', reason: 'Mudança de planos.' }, () =>
      cancelProgramming(w.t.ctx, { programmingId: programmed.id, reason: 'Mudança de planos.' }));
    expect(cancelled.state).toBe('cancelled');
    await settle(w);
    expect((await lot(w, hired.id, 2)).available).toBe(30);
  });
});

describe('the proposal door', () => {
  let manager: Hired;
  let managerUser: TestContext;

  beforeAll(async () => {
    manager = await employee(w);
    managerUser = await self(w, manager, 'vacation-manager');
  });

  async function caseOf(programmingId: Id): Promise<Id> {
    const detail = await programmingDetail(w.t.ctx, { id: programmingId, lens: 'hr' });
    return detail.approvalCaseId!;
  }

  it('does not offer or accept statutory vacation through generic requests', async () => {
    const worker = await employee(w, { managerId: manager.id });
    const user = await self(w, worker, 'vacation-generic-request');
    const view = await myTimeOff(user.ctx, {});
    expect(view.relationships.flatMap(relationship => relationship.types.map(type => type.code))).not.toContain('br.vacation');
    const date = day('2027-01-11');
    const problem = await refusal(draftRequest(user.ctx, {
      absenceTypeCode: 'br.vacation', periods: [{ startsOn: date, endsOn: date, dayPart: 'full' }], submit: true,
    }));
    expect(ruleOf(problem)).toBe('vacation_use_proposal');
  });

  it('lets the worker propose, holds the days, and confirms on the manager\'s approval; HR then issues the notice', async () => {
    const worker = await employee(w, { managerId: manager.id });
    const workerUser = await self(w, worker, 'vacation-proposer');
    const second = await lot(w, worker.id, 2);
    const proposed = await expectAuditEvent(w.t, { action: 'time-off.vacation_programming.proposed' }, () =>
      proposeVacation(workerUser.ctx, { relationshipId: worker.id, lotId: second.id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }] }));
    expect(proposed.state).toBe('pending');
    const held = await w.t.db.select().from(timeOffLotReservation).where(eq(timeOffLotReservation.requestId, proposed.id));
    expect(held.map(row => [row.quantity, row.state])).toEqual([['30', 'active']]);

    await decideCase(managerUser.ctx, { caseId: await caseOf(proposed.id), outcome: 'approved' });
    const detail = await programmingDetail(w.t.ctx, { id: proposed.id, lens: 'hr' });
    expect(detail.state).toBe('confirmed');
    // The manager does not hold `huvela.documents.manage`: the notice waits on HR's list.
    expect(detail.noticeDocumentId).toBeNull();
    const worklist = await programmingWorklist(w.t.ctx, {});
    expect(worklist.noticeToIssue.map(item => item.id)).toContain(proposed.id);
    const issued = await expectAuditEvent(w.t, { action: 'time-off.vacation_programming.notice_issued' }, () => issueVacationNotice(w.t.ctx, { programmingId: proposed.id }));
    expect(issued.state).toBe('confirmed');
    expect((await programmingDetail(w.t.ctx, { id: proposed.id, lens: 'hr' })).noticeDocumentId).not.toBeNull();
    await expect(issueVacationNotice(w.t.ctx, { programmingId: proposed.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  });

  it('lets the manager propose for a report, and refuses a colleague', async () => {
    const worker = await employee(w, { managerId: manager.id });
    const colleague = await employee(w, { managerId: manager.id });
    const colleagueUser = await self(w, colleague, 'vacation-colleague');
    const second = await lot(w, worker.id, 2);
    const periods = [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }];
    const error = await refusal(proposeVacation(colleagueUser.ctx, { relationshipId: worker.id, lotId: second.id, periods }));
    expect(['no_access', 'no_permission', 'not_found']).toContain(error.code);
    const onBehalf = await proposeVacation(managerUser.ctx, { relationshipId: worker.id, lotId: second.id, periods });
    expect(onBehalf.state).toBe('pending');
    expect((await programmingDetail(w.t.ctx, { id: onBehalf.id, lens: 'hr' })).onBehalf).toBe(true);
    const withdrawn = await withdrawVacationProposal(managerUser.ctx, { programmingId: onBehalf.id, reason: 'Datas erradas.' });
    expect(withdrawn.state).toBe('withdrawn');
    const held = await w.t.db.select().from(timeOffLotReservation).where(eq(timeOffLotReservation.requestId, onBehalf.id));
    expect(held.map(row => row.state)).toEqual(['released']);
  });

  it('refuses a proposal with errors, and sends an approved one with choices to HR, who asks the Acceptance', async () => {
    const worker = await employee(w, { managerId: manager.id });
    const workerUser = await self(w, worker, 'vacation-chooser');
    const second = await lot(w, worker.id, 2);
    const blocked = await refusal(proposeVacation(workerUser.ctx, { relationshipId: worker.id, lotId: second.id, periods: [{ startsOn: day('2026-12-23'), endsOn: day('2027-01-21') }] }));
    expect(ruleOf(blocked)).toBe('review_errors');

    const proposed = await proposeVacation(workerUser.ctx, {
      relationshipId: worker.id,
      lotId: second.id,
      periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-01-24') }, { startsOn: day('2027-02-01'), endsOn: day('2027-02-16') }],
    });
    expect(proposed.acceptances).toEqual(['split']);
    await decideCase(managerUser.ctx, { caseId: await caseOf(proposed.id), outcome: 'approved' });
    expect((await programmingDetail(w.t.ctx, { id: proposed.id, lens: 'hr' })).state).toBe('awaiting_programming');
    expect((await programmingWorklist(w.t.ctx, {})).toProgram.map(item => item.id)).toContain(proposed.id);

    const asked = await confirmProgramming(w.t.ctx, { programmingId: proposed.id });
    expect(asked.state).toBe('awaiting_acceptance');
    const detail = await programmingDetail(w.t.ctx, { id: proposed.id, lens: 'hr' });
    const shown = await acceptanceToShow(workerUser.ctx, { requestId: detail.choicesAcceptanceId! });
    await acceptDocument(workerUser.ctx, { requestId: detail.choicesAcceptanceId!, contentHash: shown.contentHash, confirmed: true });
    expect((await acceptVacationChoices(workerUser.ctx, { programmingId: proposed.id })).state).toBe('confirmed');
    const mine = await myVacation(workerUser.ctx, {});
    const own = mine.relationships[0];
    expect(own?.status === 'supported' && own.programmings.map(item => [item.id, item.state])).toEqual([[proposed.id, 'confirmed']]);
  });
});

describe('the 13th-salary advance', () => {
  it('is elected by the worker in January only, and read by year', async () => {
    const hired = await employee(w);
    const workerUser = await self(w, hired, 'vacation-thirteenth');
    const closed = await refusal(electThirteenthAdvance(workerUser.ctx, { relationshipId: hired.id }));
    expect(closed.code).toBe('domain_rule_violated');
    expect(ruleOf(closed)).toBe('election_window_closed');
    const elected = await expectAuditEvent(w.t, { action: 'time-off.thirteenth_advance.elected' }, () =>
      electThirteenthAdvance(w.t.ctx, { relationshipId: hired.id, requestedOn: day('2026-01-20') }));
    expect(elected).toMatchObject({ year: 2026, state: 'requested' });
    expect(await thirteenthAdvance(w.t.ctx, { relationshipId: hired.id, year: 2026 })).toMatchObject({ id: elected.id });
    expect(await thirteenthAdvance(w.t.ctx, { relationshipId: hired.id, year: 2027 })).toBeNull();
    const notElected = await refusal(programVacation(w.t.ctx, {
      relationshipId: hired.id, lotId: (await lot(w, hired.id, 2)).id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }], thirteenthAdvance: true,
    }));
    expect(ruleOf(notElected)).toBe('thirteenth_not_elected');
  });
});

describe('the risk list', () => {
  it('lists an overdue lot under its bucket, and drops it once it is programmed', async () => {
    const hired = await employee(w);
    const risks = await vacationRisks(w.t.ctx, { legalEntityId: w.brazil, lens: 'hr' });
    const mine = risks.items.filter(item => item.relationshipId === hired.id);
    expect(mine.map(item => [item.sequence, item.bucket])).toEqual([[1, 'overdue'], [2, 'to_program']]);
    expect(risks.counts.overdue).toBeGreaterThan(0);
    await programVacation(w.t.ctx, {
      relationshipId: hired.id,
      lotId: (await lot(w, hired.id, 1)).id,
      periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }],
      exceptions: [{ code: 'after_concession_deadline', periodIndex: 0, reason: 'Férias vencidas: programadas assim que possível.' }],
    });
    await settle(w);
    const after = await vacationRisks(w.t.ctx, { legalEntityId: w.brazil, lens: 'hr' });
    expect(after.items.filter(item => item.relationshipId === hired.id).map(item => item.sequence)).toEqual([2]);
  });
});

describe('the opening state', () => {
  it('anchors the replay on the first period Huvela did not see, recorded by hand', async () => {
    const hired = await employee(w, { start: '2019-06-03' });
    const before = await lotsOf(w, hired.id);
    expect(before.length).toBeGreaterThan(5);
    const opened = await expectAuditEvent(w.t, { action: 'time-off.vacation_opening.recorded' }, () => recordVacationOpening(w.t.ctx, {
      relationshipId: hired.id, regimeCode: 'br.clt_vacation', sequence: 6, earnFrom: day('2024-06-03'), daysTaken: 30, daysSold: 0, unjustifiedAbsences: 0,
    }));
    expect(await vacationOpening(w.t.ctx, { relationshipId: hired.id })).toEqual([expect.objectContaining({ id: opened.id, sequence: 6, daysTaken: 30 })]);
    // The periods before the anchor are closed, never deleted.
    const all = await lotsOf(w, hired.id);
    expect(all.filter(item => item.sequence < 6).map(item => [item.state, item.stateReason])).toEqual(Array.from({ length: 5 }, () => ['closed', 'huvela.time_off_programming.reasons.before_opening']));
    const after = all.filter(item => item.state !== 'closed');
    expect(after.map(item => [item.sequence, item.earnFrom, item.available])).toEqual([
      [6, '2024-06-03', 0],
      [7, '2025-06-03', 30],
      [8, '2026-06-03', expect.any(Number)],
    ]);
  });

  it('is imported from a sheet naming the relationship by Registration Number', async () => {
    registerImportJobs({ clock: w.t.clock });
    const hired = await employee(w, { start: '2020-02-03' });
    const [listed] = await relationshipsIn(w.t.ctx, { legalEntityIds: [w.brazil], on: day('2026-11-14'), reader: 'organization', filters: { personIds: [hired.personId] } });
    const number = listed?.registrationNumber;
    expect(number).toBeTruthy();
    const taxId = (await listLegalEntities(w.t.ctx, {})).find(entity => entity.id === w.brazil)!.taxId;
    const header = 'Country [legal_entity_country],Tax ID [legal_entity_tax_id],Number [registration_number],Regime [regime],Sequence [sequence],From [earn_from],Taken [days_taken],Sold [days_sold],Absences [unjustified_absences]';
    const started = await startRun(w.t.ctx, {
      files: [{ name: 'time-off.vacation_opening.csv', content: Buffer.from([header, `BR,${taxId},${number},br.clt_vacation,6,2025-02-03,20,10,0`].join('\n'), 'utf8').toString('base64') }],
      mode: 'initial_load',
      cutoverDate: day('2026-11-01'),
    });
    await validateRun(w.t.ctx, { runId: started.id }, { expectedVersion: started.version });
    await w.t.jobs.run({ name: VALIDATE_JOB });
    const validated = await getRun(w.t.ctx, { runId: started.id });
    await commitRun(w.t.ctx, { runId: validated.id }, { expectedVersion: validated.version });
    await w.t.jobs.run({ name: COMMIT_JOB });
    const committed = await getRun(w.t.ctx, { runId: started.id });
    expect(committed, JSON.stringify(committed.failure)).toMatchObject({ state: 'committed', createdRecords: 1 });
    expect(await vacationOpening(w.t.ctx, { relationshipId: hired.id })).toEqual([expect.objectContaining({ sequence: 6, daysTaken: 20, daysSold: 10, importRunId: started.id })]);
    expect((await lotsOf(w, hired.id)).find(item => item.state !== 'closed')).toMatchObject({ sequence: 6, available: 0, sold: 10 });
  });
});

describe('the termination reading', () => {
  it('returns days per lot with the dataset pins, and says what a termination would cut', async () => {
    const hired = await employee(w);
    const reading = await settlement(w.t.ctx, { relationshipId: hired.id, legalEnd: day('2026-11-30'), reasonClass: 'dismissal_without_cause' });
    expect(reading.status).toBe('settled');
    expect(reading.lots.map(item => [item.sequence, item.kind])).toEqual(expect.arrayContaining([[1, 'overdue'], [2, 'vested_unused'], [3, 'proportional']]));
    expect(reading.pins.map(pin => pin.key)).toContain('time-off.clt-vacation');
    const programmed = await programVacation(w.t.ctx, { relationshipId: hired.id, lotId: (await lot(w, hired.id, 2)).id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }] });
    expect(await vacationTerminationCheck(w.t.ctx, { relationshipId: hired.id, lastDay: day('2027-01-20') })).toEqual({
      cancelled: [],
      truncated: [{ programmingId: programmed.id, startsOn: '2027-01-11', endsOn: '2027-02-09' }],
    });
    const hr = await approver(w, 'vacation-cut-approver');
    const ending = await requestTermination(w.t.ctx, { relationshipId: hired.id, lastDay: day('2027-01-20'), reasonCode: 'resignation' });
    await decideCaseFor(hr, ending.approvalCaseId!, 'approved');
    await settle(w);
    expect(await vacationTerminationCheck(w.t.ctx, { relationshipId: hired.id, lastDay: day('2027-01-20') })).toEqual({ cancelled: [], truncated: [] });
    const after = await settlement(w.t.ctx, { relationshipId: hired.id, legalEnd: day('2027-01-20'), reasonClass: 'resignation' });
    expect(after).toMatchObject({ status: 'settled', lots: expect.arrayContaining([expect.objectContaining({ sequence: 2, days: '20' })]) });
  });

  it('is unknown while nothing was replayed and no opening row exists, and settled from the opening row', async () => {
    // Confirmed, but the replay its confirmation triggers has not run yet.
    const hired = await hire(w, { legalEntityId: w.brazil, start: '2018-04-02' });
    const unknown = await settlement(w.t.ctx, { relationshipId: hired.id, legalEnd: day('2026-11-30'), reasonClass: 'dismissal_without_cause' });
    expect(unknown).toMatchObject({ status: 'unknown', blockers: ['huvela.time_off_programming.settlement.blockers.opening_missing'] });
    await recordVacationOpening(w.t.ctx, {
      relationshipId: hired.id, regimeCode: 'br.clt_vacation', sequence: 8, earnFrom: day('2025-04-02'), daysTaken: 0, daysSold: 0, unjustifiedAbsences: 0,
    });
    await settle(w);
    const settled = await settlement(w.t.ctx, { relationshipId: hired.id, legalEnd: day('2026-11-30'), reasonClass: 'dismissal_without_cause' });
    expect(settled).toMatchObject({ status: 'settled', blockers: [] });
    expect(settled.lots.filter(item => item.kind !== 'forfeited').map(item => [item.sequence, item.kind])).toEqual([[8, 'vested_unused'], [9, 'proportional']]);
  });
});

describe('typed errors', () => {
  it('names the field of an invalid input and refuses an unknown programming', async () => {
    const hired = await employee(w);
    const second = await lot(w, hired.id, 2);
    const empty = await refusal(programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods: [] }));
    expect(empty).toMatchObject({ code: 'invalid_input' });
    const backwards = await refusal(programVacation(w.t.ctx, { relationshipId: hired.id, lotId: second.id, periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-01-01') }] }));
    expect(backwards.details).toMatchObject({ rule: 'period_dates', issues: [{ path: ['periods', '0'] }] });
    await expect(programmingDetail(w.t.ctx, { id: hired.id, lens: 'hr' })).rejects.toMatchObject({ code: 'not_found' });
  });
});
