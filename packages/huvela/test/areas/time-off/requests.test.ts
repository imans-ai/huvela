/**
 * Balances and requests of time off through the area's entry point (ADR 0030, ADR 0031): a worker
 * of the Lisbon entity asks for days of annual leave under the company policy; the request holds
 * them on the lots, the line manager approves it through the default route and, in the deciding
 * transaction, the Absence is written and the reservation becomes consumption; a rejection, a
 * return and a withdrawal release what was held; a protected type is a notice with no Approval
 * Case; overlaps and a shortfall are refused with typed errors.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  awayOn, balances, cancelRequest, coverage, draftRequest, giveNotice, ledger, myTimeOff, previewRequest, reconcile, requestDetail, submitRequest, teamTimeOff,
  updateRequest, withdrawRequest,
} from '../../../server/areas/time-off';
import { timeOffLotReservation, timeOffRequest } from '../../../server/areas/time-off/schema';
import { approvalCase } from '../../../server/kernel/approvals/schema';
import { decideCase } from '../../../server/kernel/approvals';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { notification } from '../../../server/kernel/notifications/schema';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { type TestContext, expectAuditEvent } from '../../support';
import { ANNUAL_LEAVE, type Hired, type World, companyPolicy, day, hire, self, settle, world } from './world';

afterEach(() => {
  vi.clearAllMocks();
});

async function rejects(act: Promise<unknown>, code: string, rule?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (rule) expect(((error as HuvelaError).details as { rule?: string } | undefined)?.rule ?? (error as HuvelaError).i18nKey).toContain(rule);
}

const days = (from: string, to: string) => [{ startsOn: day(from), endsOn: day(to), dayPart: 'full' as const }];

async function eventsOf(t: TestContext, subjectId: Id) {
  const rows = await t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.subjectId, subjectId)));
  return rows.map(row => ({ type: row.type, data: row.data as Record<string, unknown> }));
}

async function caseOf(t: TestContext, requestId: Id): Promise<Id> {
  const [row] = await t.db.select().from(timeOffRequest).where(eq(timeOffRequest.id, requestId));
  return row!.approvalCaseId!;
}

async function reservations(t: TestContext, requestId: Id) {
  return (await t.db.select().from(timeOffLotReservation).where(eq(timeOffLotReservation.requestId, requestId))).map(row => [row.state, row.quantity]);
}

const available = async (t: TestContext, relationshipId: Id) => (await balances(t.ctx, { relationshipId })).types.find(type => type.absenceTypeCode === ANNUAL_LEAVE)?.total;

let w: World;
let manager: Hired;
let worker: Hired;
let colleague: Hired;
let workerUser: TestContext;
let managerUser: TestContext;

beforeAll(async () => {
  w = await world();
  await companyPolicy(w);
  manager = await hire(w);
  worker = await hire(w, { managerId: manager.id });
  colleague = await hire(w, { managerId: manager.id });
  await settle(w);
  for (const hired of [manager, worker, colleague]) await reconcile(w.t.ctx, { relationshipId: hired.id });
  workerUser = await self(w, worker, 'worker');
  managerUser = await self(w, manager, 'manager');
});

describe('the balance', () => {
  it('grants the policy\'s cycle as one lot with its deadline, and says it in the worker\'s own view', async () => {
    expect(await available(w.t, worker.id)).toMatchObject({ earned: '22', available: '22', reserved: '0' });
    const mine = await myTimeOff(workerUser.ctx, {});
    expect(mine.linked).toBe(true);
    const [relationship] = mine.relationships;
    expect(relationship?.balances).toEqual([expect.objectContaining({
      absenceTypeCode: ANNUAL_LEAVE, status: 'known', nextDeadline: { on: '2026-12-31', quantity: '22' },
      lots: [expect.objectContaining({ source: 'policy', earnFrom: '2026-01-01', useBy: '2026-12-31', expiresOn: '2027-01-01', state: 'vested', available: '22' })],
    })]);
    expect(relationship?.types.map(type => [type.code, type.mode])).toEqual(expect.arrayContaining([[ANNUAL_LEAVE, 'request'], ['generic.sickness', 'notice']]));
  });

  it('is reconciled idempotently: a second run posts nothing', async () => {
    expect(await reconcile(w.t.ctx, { relationshipId: worker.id })).toEqual({ changedLots: 0 });
    await settle(w);
    expect((await ledger(w.t.ctx, { relationshipId: worker.id })).map(entry => [entry.kind, entry.quantity])).toEqual([['grant', '22']]);
  });
});

describe('a request through its route', () => {
  it('is checked live, held on the lots when sent, and approved by the line manager in one transaction with its Absence', async () => {
    const preview = await previewRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-07', '2026-12-11') });
    expect(preview).toMatchObject({ problemKey: null, quantity: '5', unit: 'working_days', mode: 'request', balance: 'ok', availableBefore: '22', availableAfter: '17' });

    const sent = await expectAuditEvent(w.t, { action: 'time-off.request.submitted', subject: { kind: 'time_off_request' } },
      () => draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-07', '2026-12-11'), note: 'Viagem a Évora.', submit: true }));
    expect(sent).toMatchObject({ state: 'pending' });
    expect(await reservations(w.t, sent.id)).toEqual([['active', '5']]);
    expect(await available(w.t, worker.id)).toMatchObject({ reserved: '5', available: '17' });

    const [caseRow] = await w.t.db.select().from(approvalCase).where(eq(approvalCase.id, await caseOf(w.t, sent.id)));
    expect(caseRow?.facts).toMatchObject({ type: ANNUAL_LEAVE, quantity: 5, requested_by: 'self', exceeds_balance: false });

    const team = await teamTimeOff(managerUser.ctx, { from: day('2026-12-01'), to: day('2026-12-31') });
    expect(team.pending.map(item => [item.id, item.name.length > 0])).toEqual([[sent.id, true]]);

    await decideCase(managerUser.ctx, { caseId: await caseOf(w.t, sent.id), outcome: 'approved' });
    const detail = await requestDetail(workerUser.ctx, { requestId: sent.id });
    expect(detail).toMatchObject({ state: 'approved', phase: 'scheduled', fulfilment: 'done', actions: { cancel: true, withdraw: false } });
    expect(await reservations(w.t, sent.id)).toEqual([['consumed', '5']]);
    expect(await available(w.t, worker.id)).toMatchObject({ reserved: '0', scheduled: '5', available: '17' });
    expect(await awayOn(w.t.ctx, { relationshipIds: [worker.id], from: day('2026-12-01'), to: day('2026-12-31') })).toEqual([
      expect.objectContaining({ from: '2026-12-07', to: '2026-12-11', coverage: 'full_day' }),
    ]);
    const events = await eventsOf(w.t, sent.id);
    expect(events.map(event => event.type).sort()).toEqual(['time-off.request.resolved.v1', 'time-off.request.submitted.v1']);
    for (const event of events) expect(JSON.stringify(event.data)).not.toMatch(/annual|Évora/);
    const decided = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'time-off.request_decided')));
    expect(decided).toHaveLength(1);

    // Cancelled before it starts: the Absence goes and the days return to the lot they came from.
    const cancelled = await cancelRequest(workerUser.ctx, { requestId: sent.id, reason: 'Mudança de planos.' }, { expectedVersion: detail.version });
    expect(cancelled.state).toBe('cancelled');
    expect(await awayOn(w.t.ctx, { relationshipIds: [worker.id], from: day('2026-12-01'), to: day('2026-12-31') })).toEqual([]);
    expect(await available(w.t, worker.id)).toMatchObject({ scheduled: '0', available: '22' });
    expect((await ledger(w.t.ctx, { relationshipId: worker.id })).map(entry => entry.kind)).toEqual(['grant', 'consumption', 'reversal']);
  });

  it('releases what was held when the manager rejects it or returns it, and when the worker withdraws it', async () => {
    const rejected = await draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-14', '2026-12-15'), submit: true });
    await decideCase(managerUser.ctx, { caseId: await caseOf(w.t, rejected.id), outcome: 'rejected', comment: 'Fecho do trimestre.' });
    expect((await requestDetail(workerUser.ctx, { requestId: rejected.id })).state).toBe('rejected');
    expect(await reservations(w.t, rejected.id)).toEqual([['released', '2']]);

    const returned = await draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-16', '2026-12-17'), submit: true });
    await decideCase(managerUser.ctx, { caseId: await caseOf(w.t, returned.id), outcome: 'returned', comment: 'Pode trocar para quinta e sexta?' });
    const back = await requestDetail(workerUser.ctx, { requestId: returned.id });
    expect(back).toMatchObject({ state: 'returned', actions: { edit: true, submit: true } });
    expect(await reservations(w.t, returned.id)).toEqual([['released', '2']]);
    const changed = await updateRequest(workerUser.ctx, { requestId: returned.id, absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-17', '2026-12-18') }, { expectedVersion: back.version });
    const resent = await submitRequest(workerUser.ctx, { requestId: returned.id }, { expectedVersion: changed.version });
    expect(resent.state).toBe('pending');

    const withdrawn = await withdrawRequest(workerUser.ctx, { requestId: returned.id, reason: 'Já não preciso.' }, { expectedVersion: resent.version });
    expect(withdrawn.state).toBe('withdrawn');
    expect((await reservations(w.t, returned.id)).filter(([state]) => state === 'active')).toEqual([]);
    expect(await available(w.t, worker.id)).toMatchObject({ reserved: '0', available: '22' });
  });

  it('refuses an overlap with another request or an Absence, a shortfall and a stale version, with typed errors', async () => {
    const held = await draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-21', '2026-12-22'), submit: true });
    await rejects(draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-22', '2026-12-23') }), 'domain_rule_violated', 'overlaps_request');
    await rejects(draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2027-01-04', '2027-02-26'), submit: true }), 'domain_rule_violated', 'insufficient_balance');
    await rejects(withdrawRequest(workerUser.ctx, { requestId: held.id }, { expectedVersion: held.version - 1 }), 'version_conflict');
    await rejects(draftRequest(workerUser.ctx, { absenceTypeCode: 'generic.sickness', periods: days('2026-12-28', '2026-12-29') }), 'invalid_input', 'use_notice');
    await rejects(draftRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-10', '2026-12-08') }), 'invalid_input', 'ends_before_start');
    const preview = await previewRequest(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-22', '2026-12-23') });
    expect(preview.problemKey).toBe('huvela.time_off_requests.errors.overlaps_request');
  });

  it('lets a manager ask on behalf of a report, routed past themself, and refuses someone who is neither', async () => {
    const asked = await draftRequest(managerUser.ctx, { relationshipId: colleague.id, absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-02', '2026-12-03'), submit: true });
    const [row] = await w.t.db.select().from(timeOffRequest).where(eq(timeOffRequest.id, asked.id));
    expect(row).toMatchObject({ requestedBy: 'manager', state: 'pending' });
    const forYou = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'time-off.request_for_you')));
    expect(forYou.length).toBeGreaterThan(0);
    const colleagueUser = await self(w, colleague, 'colleague');
    await rejects(draftRequest(colleagueUser.ctx, { relationshipId: worker.id, absenceTypeCode: ANNUAL_LEAVE, periods: days('2027-01-05', '2027-01-05') }), 'no_access');
    // The colleague sees that the report is away, never the type.
    const seen = await coverage(colleagueUser.ctx, { relationshipId: colleague.id, from: day('2026-12-01'), to: day('2026-12-31') });
    expect(seen.every(entry => entry.kind === 'away')).toBe(true);
  });
});

describe('a notice of a protected type', () => {
  it('opens no Approval Case, records a reported Absence and tells the manager the dates only', async () => {
    const notice = await giveNotice(workerUser.ctx, { absenceTypeCode: 'generic.sickness', periods: days('2026-11-16', '2026-11-17'), note: 'Gripe.' });
    expect(notice.state).toBe('approved');
    const [row] = await w.t.db.select().from(timeOffRequest).where(eq(timeOffRequest.id, notice.id));
    expect(row).toMatchObject({ kind: 'notice', approvalCaseId: null, fulfilment: 'done', shownTypeCode: null });
    const away = await awayOn(w.t.ctx, { relationshipIds: [worker.id], from: day('2026-11-16'), to: day('2026-11-17') });
    expect(away).toHaveLength(1);
    const told = await w.t.db.select().from(notification).where(and(eq(notification.organizationId, w.t.organization.id), eq(notification.type, 'time-off.team_member_away')));
    expect(told).toHaveLength(1);
    expect(JSON.stringify(told[0]?.params)).not.toMatch(/sick|Gripe/);
    const team = await teamTimeOff(managerUser.ctx, { from: day('2026-11-16'), to: day('2026-11-30') });
    expect(team.away.filter(item => item.relationshipId === worker.id).map(item => [item.type, item.state])).toEqual([[null, 'reported']]);
    await rejects(giveNotice(workerUser.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2027-01-11', '2027-01-11') }), 'invalid_input', 'use_request');
    await rejects(giveNotice(workerUser.ctx, { absenceTypeCode: 'generic.sickness', periods: days('2026-09-01', '2026-09-02') }), 'domain_rule_violated', 'notice_too_old');
  });
});
