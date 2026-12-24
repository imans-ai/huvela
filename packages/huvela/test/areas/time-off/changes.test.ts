/**
 * Changes to what was approved or recorded, through the area's entry point: a worker amends an
 * approved request (the extra quantity held while it waits, the original's Absences replaced on
 * approval) or cancels it (at once before the start, routed when someone else asks); HR asks for a
 * balance adjustment that another leave administrator decides, and restores days returned to an
 * expired lot; the ledger follows every change of an Absence, idempotently; an applied termination
 * cancels the approved time off after the last day and ends a running absence on it, and when the
 * termination is cancelled its effects wait on HR's worklist to be restored or dismissed. Then the
 * shared access cases of the worklists' routes.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import adjustmentsRoute from '../../../server/api/huvela/ui/time-off/adjustments.get';
import terminationsRoute from '../../../server/api/huvela/ui/time-off/terminations.get';
import { cancelMovement, requestTermination } from '../../../server/areas/people';
import {
  amendRequest, awayOn, balanceAdjustments, balances, changeAbsence, dismissTerminationEffect, draftRequest, followAbsence, ledger, reconcile, recordAbsence,
  requestBalanceAdjustment, requestCancellation, requestChanges, requestDetail, restoreAfterTermination, restoreExpired, terminationWorklist,
  withdrawBalanceAdjustment, withdrawRequest,
} from '../../../server/areas/time-off';
import { timeOffEntitlementLot, timeOffLotReservation, timeOffRequest } from '../../../server/areas/time-off/schema';
import { approvalCase } from '../../../server/kernel/approvals/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { type TestContext, describeAccessCases, expectAuditEvent, recordTestAuditEvent } from '../../support';
import { approver, decideCaseFor, leaveAdministrator } from './changes-world';
import { ANNUAL_LEAVE, type Hired, type World, companyPolicy, day, hire, self, settle, world } from './world';

// Exercise Time Off's reaction to a People termination independently of Journeys.
vi.mock('../../../server/composition/journeys/offboarding', () => ({ register: () => {} }));

afterEach(() => {
  vi.clearAllMocks();
});

async function rejects(act: Promise<unknown>, code: string, rule?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (rule) expect(((error as HuvelaError).details as { rule?: string } | undefined)?.rule ?? (error as HuvelaError).i18nKey).toContain(rule);
}

const days = (from: string, to: string) => [{ startsOn: day(from), endsOn: day(to), dayPart: 'full' as const }];

async function caseOf(t: TestContext, requestId: Id): Promise<Id> {
  const [row] = await t.db.select().from(timeOffRequest).where(eq(timeOffRequest.id, requestId));
  return row!.approvalCaseId!;
}

async function reservations(t: TestContext, requestId: Id) {
  return (await t.db.select().from(timeOffLotReservation).where(eq(timeOffLotReservation.requestId, requestId))).map(row => [row.state, row.quantity]);
}

const total = async (t: TestContext, relationshipId: Id) => (await balances(t.ctx, { relationshipId })).types.find(type => type.absenceTypeCode === ANNUAL_LEAVE)?.total;

const kinds = async (t: TestContext, relationshipId: Id) => (await ledger(t.ctx, { relationshipId })).map(entry => [entry.kind, entry.quantity]);

const away = async (t: TestContext, relationshipId: Id, from = '2026-11-15', to = '2027-01-31') =>
  (await awayOn(t.ctx, { relationshipIds: [relationshipId], from: day(from), to: day(to) })).map(stretch => [stretch.from, stretch.to]);

let w: World;
let manager: Hired;
let managerUser: TestContext;

/** A worker of the Lisbon entity under the manager, reconciled, with their own session. */
async function worker(id: string): Promise<{ hired: Hired; user: TestContext }> {
  const hired = await hire(w, { managerId: manager.id });
  await settle(w);
  await reconcile(w.t.ctx, { relationshipId: hired.id });
  return { hired, user: await self(w, hired, id) };
}

/** A request the worker asks for and the manager approves. */
async function approved(user: TestContext, from: string, to: string): Promise<Id> {
  const sent = await draftRequest(user.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days(from, to), submit: true });
  await decideCaseFor(managerUser, await caseOf(w.t, sent.id), 'approved');
  return sent.id;
}

/** The ledger's reaction run again, as a replayed event would run it. */
const replayFollow = defineCommand('test.replayFollow', async (ctx, input: { absenceId: Id }) => {
  await followAbsence(ctx, { absenceId: input.absenceId, reason: 'replay' });
  await recordTestAuditEvent(ctx);
});

const versionOf = async (user: TestContext, requestId: Id) => (await requestDetail(user.ctx, { requestId })).version;

beforeAll(async () => {
  w = await world();
  await companyPolicy(w);
  manager = await hire(w);
  await settle(w);
  managerUser = await self(w, manager, 'changes-manager');
});

describe('an amendment', () => {
  it('holds only the extra quantity while it waits, then replaces the original\'s Absences in the deciding transaction', async () => {
    const { hired, user } = await worker('amending-worker');
    const original = await approved(user, '2026-12-07', '2026-12-11');
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '5', available: '17' });

    const changes = await requestChanges(user.ctx, { requestId: original });
    expect(changes).toMatchObject({ changeable: true, waiting: false, from: '2026-12-07', to: '2026-12-11', items: [] });

    const amendment = await expectAuditEvent(w.t, { action: 'time-off.request.amendment_requested', subject: { kind: 'time_off_request' } },
      () => amendRequest(user.ctx, { requestId: original, periods: days('2026-12-14', '2026-12-21'), note: 'Mudou a data da viagem.' }, { expectedVersion: changes.version }));
    expect(amendment).toMatchObject({ kind: 'amendment', state: 'pending', originalRequestId: original });
    // Six working days asked, five already consumed: one is held.
    expect(await reservations(w.t, amendment.id)).toEqual([['active', '1']]);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '5', reserved: '1', available: '16' });
    // The original stays in force until the amendment resolves.
    expect(await away(w.t, hired.id)).toEqual([['2026-12-07', '2026-12-11']]);
    expect(await requestChanges(user.ctx, { requestId: original })).toMatchObject({ waiting: true, changeable: false, items: [{ id: amendment.id, kind: 'amendment', state: 'pending' }] });
    const [caseRow] = await w.t.db.select().from(approvalCase).where(eq(approvalCase.id, await caseOf(w.t, amendment.id)));
    expect(caseRow).toMatchObject({ requestType: 'time-off.amendment' });
    expect(caseRow?.facts).toMatchObject({ quantity: 6, requested_by: 'self', type: ANNUAL_LEAVE });

    await rejects(amendRequest(user.ctx, { requestId: original, periods: days('2026-12-28', '2026-12-29') }), 'domain_rule_violated', 'change_waiting');

    await decideCaseFor(managerUser, await caseOf(w.t, amendment.id), 'approved');
    expect(await requestDetail(user.ctx, { requestId: original })).toMatchObject({ state: 'cancelled' });
    expect(await requestDetail(user.ctx, { requestId: amendment.id })).toMatchObject({ state: 'approved', fulfilment: 'done' });
    const [row] = await w.t.db.select().from(timeOffRequest).where(eq(timeOffRequest.id, original));
    expect(row?.endReason).toBe('huvela.time_off_changes.end_reasons.amended');
    expect(await away(w.t, hired.id)).toEqual([['2026-12-14', '2026-12-21']]);
    expect(await reservations(w.t, amendment.id)).toEqual([['consumed', '1']]);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '6', reserved: '0', available: '16' });
    expect(await kinds(w.t, hired.id)).toEqual([['grant', '22'], ['consumption', '-5'], ['reversal', '5'], ['consumption', '-6']]);
  });

  it('is refused for the past, an unchanged plan, a stale version and a request that is not approved', async () => {
    const { user } = await worker('refused-worker');
    const original = await approved(user, '2026-12-07', '2026-12-08');
    const version = await versionOf(user, original);
    await rejects(amendRequest(user.ctx, { requestId: original, periods: days('2026-11-02', '2026-11-03') }, { expectedVersion: version }), 'invalid_input', 'retroactive');
    await rejects(amendRequest(user.ctx, { requestId: original, periods: days('2026-12-07', '2026-12-08') }, { expectedVersion: version }), 'invalid_input', 'nothing_changed');
    await rejects(amendRequest(user.ctx, { requestId: original, periods: days('2026-12-09', '2026-12-10') }, { expectedVersion: version + 1 }), 'version_conflict');
    const pending = await draftRequest(user.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-16', '2026-12-16'), submit: true });
    await rejects(amendRequest(user.ctx, { requestId: pending.id, periods: days('2026-12-17', '2026-12-17') }), 'domain_rule_violated', 'not_changeable');
  });

  it('releases what it held when the manager rejects it, and leaves the original as it was', async () => {
    const { hired, user } = await worker('rejected-amendment');
    const original = await approved(user, '2026-12-07', '2026-12-08');
    const amendment = await amendRequest(user.ctx, { requestId: original, periods: days('2026-12-09', '2026-12-11') });
    expect(await reservations(w.t, amendment.id)).toEqual([['active', '1']]);
    await decideCaseFor(managerUser, await caseOf(w.t, amendment.id), 'rejected');
    expect(await requestDetail(user.ctx, { requestId: amendment.id })).toMatchObject({ state: 'rejected' });
    expect(await requestDetail(user.ctx, { requestId: original })).toMatchObject({ state: 'approved' });
    expect(await reservations(w.t, amendment.id)).toEqual([['released', '1']]);
    expect(await away(w.t, hired.id)).toEqual([['2026-12-07', '2026-12-08']]);
    // A waiting change can also be withdrawn: the original may be changed again.
    const second = await amendRequest(user.ctx, { requestId: original, periods: days('2026-12-14', '2026-12-15') });
    await withdrawRequest(user.ctx, { requestId: second.id }, { expectedVersion: second.version });
    expect(await requestChanges(user.ctx, { requestId: original })).toMatchObject({ waiting: false, changeable: true });
  });
});

describe('a cancellation', () => {
  it('is at once when the worker cancels their own request before the start', async () => {
    const { hired, user } = await worker('cancelling-worker');
    const original = await approved(user, '2026-12-07', '2026-12-09');
    const version = await versionOf(user, original);
    const done = await expectAuditEvent(w.t, { action: 'time-off.request.cancelled', subject: { kind: 'time_off_request', id: original } },
      () => requestCancellation(user.ctx, { requestId: original, reason: 'A viagem foi cancelada.' }, { expectedVersion: version }));
    expect(done).toMatchObject({ id: original, kind: 'request', state: 'cancelled' });
    expect(await away(w.t, hired.id)).toEqual([]);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '0', available: '22' });
    expect(await kinds(w.t, hired.id)).toEqual([['grant', '22'], ['consumption', '-3'], ['reversal', '3']]);
  });

  it('is routed when HR asks for it, and its approval cancels the Absences and returns the days', async () => {
    const { hired, user } = await worker('routed-cancellation');
    const original = await approved(user, '2026-12-14', '2026-12-15');
    const asked = await expectAuditEvent(w.t, { action: 'time-off.request.cancellation_requested' },
      () => requestCancellation(w.t.ctx, { requestId: original, reason: 'Fecho de inventário nessa semana.' }));
    expect(asked).toMatchObject({ kind: 'cancellation', state: 'pending', originalRequestId: original });
    const [caseRow] = await w.t.db.select().from(approvalCase).where(eq(approvalCase.id, await caseOf(w.t, asked.id)));
    expect(caseRow).toMatchObject({ requestType: 'time-off.cancellation' });
    expect(caseRow?.facts).toMatchObject({ requested_by: 'hr' });
    expect(await away(w.t, hired.id)).toEqual([['2026-12-14', '2026-12-15']]);

    await decideCaseFor(managerUser, await caseOf(w.t, asked.id), 'approved');
    expect(await requestDetail(user.ctx, { requestId: original })).toMatchObject({ state: 'cancelled' });
    expect(await requestDetail(user.ctx, { requestId: asked.id })).toMatchObject({ state: 'approved' });
    expect(await away(w.t, hired.id)).toEqual([]);
    expect(await total(w.t, hired.id)).toMatchObject({ available: '22' });
  });

  it('is refused without a reason and for someone outside the relationship\'s reach', async () => {
    const { user } = await worker('cancel-refused');
    const other = await worker('cancel-outsider');
    const original = await approved(user, '2026-12-16', '2026-12-16');
    await rejects(requestCancellation(user.ctx, { requestId: original, reason: ' ' }), 'invalid_input', 'reason_required');
    const refused = await requestCancellation(other.user.ctx, { requestId: original, reason: 'Não é meu.' }).then(() => null, (error: unknown) => error);
    expect(HuvelaError.is(refused, 'no_access') || HuvelaError.is(refused, 'no_permission'), String(refused)).toBe(true);
  });
});

describe('the ledger follows the absence', () => {
  it('consumes an absence HR records, follows a shortening, and posts nothing twice', async () => {
    const { hired } = await worker('followed-worker');
    const recorded = await recordAbsence(w.t.ctx, { relationshipId: hired.id, typeCode: ANNUAL_LEAVE, startsOn: day('2026-12-07'), endsOn: day('2026-12-11') });
    await settle(w);
    expect(await kinds(w.t, hired.id)).toEqual([['grant', '22'], ['consumption', '-5']]);
    await changeAbsence(w.t.ctx, { absenceId: recorded.id, endsOn: day('2026-12-09') });
    await settle(w);
    expect(await kinds(w.t, hired.id)).toEqual([['grant', '22'], ['consumption', '-5'], ['reversal', '5'], ['consumption', '-3']]);
    // A replay (the handler running again, or a command calling it) posts nothing.
    await replayFollow(w.t.ctx, { absenceId: recorded.id });
    await settle(w);
    expect(await kinds(w.t, hired.id)).toHaveLength(4);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '3', available: '19' });
  });
});

describe('a balance adjustment', () => {
  it('is decided by another leave administrator and posted as one entry; a pending one can be withdrawn', async () => {
    const { hired } = await worker('adjusted-worker');
    const preparerPerson = await hire(w);
    const deciderPerson = await hire(w);
    await settle(w);
    const preparer = await leaveAdministrator(w, preparerPerson, 'leave-admin-a');
    const decider = await leaveAdministrator(w, deciderPerson, 'leave-admin-b');
    const lot = (await balances(w.t.ctx, { relationshipId: hired.id })).types.find(type => type.absenceTypeCode === ANNUAL_LEAVE)!.lots[0]!;

    await rejects(requestBalanceAdjustment(preparer.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '0', reason: 'Nada' }), 'invalid_input', 'quantity_zero');
    await rejects(requestBalanceAdjustment(preparer.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '2', reason: ' ' }), 'invalid_input', 'reason_required');
    await rejects(requestBalanceAdjustment(managerUser.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '2', reason: 'Acordo' }), 'no_permission');

    const asked = await expectAuditEvent(w.t, { action: 'time-off.balance_adjustment.requested', subject: { kind: 'time_off_balance_adjustment' } },
      () => requestBalanceAdjustment(preparer.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '2', reason: 'Dias de formação compensados, acordo de outubro.' }));
    expect(asked).toMatchObject({ kind: 'adjustment', state: 'pending' });
    const listed = await balanceAdjustments(preparer.ctx, { relationshipId: hired.id });
    expect(listed.items).toEqual([expect.objectContaining({ id: asked.id, state: 'pending', quantity: '2', approvalCaseId: expect.any(String) })]);
    expect(await total(w.t, hired.id)).toMatchObject({ earned: '22' });

    // The preparer never decides their own adjustment.
    const caseId = listed.items[0]!.approvalCaseId!;
    const own = await decideCaseFor(preparer, caseId, 'approved').then(() => null, (error: unknown) => error);
    expect(own).toBeInstanceOf(HuvelaError);
    await expectAuditEvent(w.t, { action: 'time-off.balance_adjustment.posted' }, () => decideCaseFor(decider, caseId, 'approved'));
    expect((await balanceAdjustments(preparer.ctx, { relationshipId: hired.id })).items[0]).toMatchObject({ state: 'posted' });
    expect(await kinds(w.t, hired.id)).toEqual([['grant', '22'], ['adjustment', '2']]);
    expect(await total(w.t, hired.id)).toMatchObject({ earned: '24', available: '24' });

    const second = await requestBalanceAdjustment(preparer.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '-1', reason: 'Lançado em duplicado.' });
    await rejects(withdrawBalanceAdjustment(preparer.ctx, { adjustmentId: second.id }, { expectedVersion: second.version + 1 }), 'version_conflict');
    const withdrawn = await expectAuditEvent(w.t, { action: 'time-off.balance_adjustment.withdrawn' },
      () => withdrawBalanceAdjustment(preparer.ctx, { adjustmentId: second.id }, { expectedVersion: second.version }));
    expect(withdrawn.state).toBe('withdrawn');
    await rejects(withdrawBalanceAdjustment(preparer.ctx, { adjustmentId: second.id }), 'domain_rule_violated', 'adjustment_closed');
    expect(await kinds(w.t, hired.id)).toEqual([['grant', '22'], ['adjustment', '2']]);
  });

  it('restores days returned to an expired lot into a new usable lot', async () => {
    const { hired } = await worker('restored-worker');
    const holder = await hire(w);
    await settle(w);
    const administrator = await leaveAdministrator(w, holder, 'leave-admin-restore');
    const lot = (await balances(w.t.ctx, { relationshipId: hired.id })).types.find(type => type.absenceTypeCode === ANNUAL_LEAVE)!.lots[0]!;
    await rejects(restoreExpired(administrator.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '1', useBy: day('2027-03-31'), reason: 'Teste' }), 'domain_rule_violated', 'lot_not_expired');

    // Arranged: the lot is past its expiry and still holds days, as after a cancellation returned them.
    await w.t.db.update(timeOffEntitlementLot).set({ state: 'expired', expiresOn: day('2026-11-01') }).where(eq(timeOffEntitlementLot.id, lot.id));
    const restored = await expectAuditEvent(w.t, { action: 'time-off.balance_adjustment.restored', subject: { kind: 'time_off_balance_adjustment' } },
      () => restoreExpired(administrator.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '2', useBy: day('2027-03-31'), reason: 'Férias canceladas pela empresa, devolvidas.' }));
    expect(restored).toMatchObject({ kind: 'restoration', state: 'posted' });
    const lots = (await balances(w.t.ctx, { relationshipId: hired.id })).types.find(type => type.absenceTypeCode === ANNUAL_LEAVE)!.lots;
    expect(lots.map(item => [item.source, item.state, item.balance, item.useBy])).toEqual(expect.arrayContaining([
      ['policy', 'expired', '20', '2026-12-31'],
      ['manual', 'vested', '2', '2027-03-31'],
    ]));
    await rejects(restoreExpired(administrator.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '30', useBy: day('2027-03-31'), reason: 'Demais' }), 'domain_rule_violated', 'more_than_returned');
    await rejects(restoreExpired(administrator.ctx, { relationshipId: hired.id, lotId: lot.id, quantity: '1', useBy: day('2026-11-01'), reason: 'Passado' }), 'invalid_input', 'use_by_in_future');
  });
});

describe('a termination', () => {
  it('cancels approved time off after the last day, ends a running absence, withdraws what waits, and is undone through the worklist', async () => {
    const { hired, user } = await worker('leaving-worker');
    await recordAbsence(w.t.ctx, { relationshipId: hired.id, typeCode: ANNUAL_LEAVE, startsOn: day('2026-11-25'), endsOn: day('2026-12-04') });
    const after = await approved(user, '2026-12-09', '2026-12-10');
    const waiting = await draftRequest(user.ctx, { absenceTypeCode: ANNUAL_LEAVE, periods: days('2026-12-15', '2026-12-16'), submit: true });
    await settle(w);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '10', reserved: '2' });

    const hr = await approver(w, 'termination-approver');
    const ending = await requestTermination(w.t.ctx, { relationshipId: hired.id, lastDay: day('2026-11-30'), reasonCode: 'resignation' });
    await decideCaseFor(hr, ending.approvalCaseId!, 'approved');
    await settle(w);

    expect(await away(w.t, hired.id)).toEqual([['2026-11-25', '2026-11-30']]);
    expect(await requestDetail(w.t.ctx, { requestId: after })).toMatchObject({ state: 'cancelled' });
    expect(await requestDetail(w.t.ctx, { requestId: waiting.id })).toMatchObject({ state: 'withdrawn' });
    expect(await reservations(w.t, waiting.id)).toEqual([['released', '2']]);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '4', reserved: '0' });
    // Nothing to restore while the termination stands; a replay changes nothing.
    expect((await terminationWorklist(w.t.ctx, {})).items.filter(item => item.relationshipId === hired.id)).toEqual([]);
    const entries = (await kinds(w.t, hired.id)).length;
    await settle(w);
    expect(await kinds(w.t, hired.id)).toHaveLength(entries);

    await cancelMovement(w.t.ctx, { movementId: ending.movementId, reason: 'A pessoa decidiu ficar.' });
    await settle(w);
    const items = (await terminationWorklist(w.t.ctx, {})).items.filter(item => item.relationshipId === hired.id);
    expect(items.map(item => [item.subjectKind, item.action, item.state, item.previousStartsOn, item.previousEndsOn]).sort()).toEqual([
      ['absence', 'cancelled', 'restorable', '2026-12-09', '2026-12-10'],
      ['absence', 'truncated', 'restorable', '2026-11-25', '2026-12-04'],
      ['request', 'withdrawn', 'restorable', '2026-12-15', '2026-12-16'],
    ]);
    expect(items.find(item => item.subjectKind === 'absence')?.type?.code).toBe(ANNUAL_LEAVE);

    const truncated = items.find(item => item.action === 'truncated')!;
    await rejects(restoreAfterTermination(w.t.ctx, { effectId: truncated.id }, { expectedVersion: truncated.version + 1 }), 'version_conflict');
    await expectAuditEvent(w.t, { action: 'time-off.termination_effect.restored' }, () => restoreAfterTermination(w.t.ctx, { effectId: truncated.id }, { expectedVersion: truncated.version }));
    const cancelled = items.find(item => item.action === 'cancelled')!;
    const restored = await restoreAfterTermination(w.t.ctx, { effectId: cancelled.id }, { expectedVersion: cancelled.version });
    expect(restored).toMatchObject({ state: 'restored', absenceId: expect.any(String) });
    const withdrawn = items.find(item => item.action === 'withdrawn')!;
    await rejects(restoreAfterTermination(w.t.ctx, { effectId: withdrawn.id }), 'domain_rule_violated', 'request_not_restorable');
    await rejects(dismissTerminationEffect(w.t.ctx, { effectId: withdrawn.id, reason: ' ' }), 'invalid_input', 'reason_required');
    await dismissTerminationEffect(w.t.ctx, { effectId: withdrawn.id, reason: 'A pessoa vai pedir de novo.' }, { expectedVersion: withdrawn.version });
    await settle(w);

    expect((await terminationWorklist(w.t.ctx, {})).items.filter(item => item.relationshipId === hired.id)).toEqual([]);
    expect(await away(w.t, hired.id)).toEqual([['2026-11-25', '2026-12-04'], ['2026-12-09', '2026-12-10']]);
    expect(await total(w.t, hired.id)).toMatchObject({ scheduled: '10', reserved: '0' });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/adjustments',
  route: adjustmentsRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
});

describeAccessCases({
  name: 'GET /api/huvela/ui/time-off/terminations',
  route: terminationsRoute,
  arrange: async () => ({ query: {} }),
  anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
});
