/**
 * The Time Off Request's commands. Who acts is decided by the access module (`actingFor`): the
 * worker for themself, a manager on behalf of a current report (recorded as such), HR for anyone in
 * their Grant.
 *
 * - `draftRequest`: a request of a type whose request mode is `approval`, with its periods counted
 *   in the type's unit; `submit: true` sends it at once (the phone's one-tap path).
 * - `updateRequest`: a draft or a returned request's type, periods and note.
 * - `submitRequest`: checks the periods again, holds the quantity on the lots (a shortfall beyond the
 *   policy's negative limit is refused), opens or amends the Approval Case with a new revision.
 * - `withdrawRequest`: the requester takes back a draft, a pending or a returned request; the
 *   reservation is released and the case cancelled.
 * - `cancelRequest`: an approved request that has not started is cancelled without approval: its
 *   Absences are cancelled and their consumption returned to the original lots (a routed
 *   cancellation, and amendments, are in `./changes`).
 * - `giveNotice`: a protected type, or one whose request mode is `notification`: no Approval Case;
 *   a `reported` Absence awaits HR's confirmation and the evidence, and the line manager is told
 *   the dates. Its reach into the past is limited (30 days by default).
 */
import { and, eq } from 'drizzle-orm';
import { cancelCase, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { nextNumber } from '../../../kernel/numbering';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { cancel as cancelAbsence, record as recordAbsences } from '../entitlements/absence-core';
import { Quantity } from '../entitlements/domain/quantity';
import { type RelationshipAnchors, anchorsOf } from '../entitlements/lots';
import { checkDraw, release, reserve, reverse } from '../entitlements/reservations';
import { crossesBlackout } from './blackout';
import {
  type CheckedPeriods, type PeriodInput, type RequestRow, actingFor, checkPeriods, firstDay, lastDay, loadRequest, periodChanges, periodOf, relationshipFor,
  shownCodeOf, writePeriods,
} from './common';
import { cancellableOn, may } from './domain/lifecycle';
import { applyResolution } from './effect';
import { refuse } from './errors';
import { requestCancelled, requestSubmitted, requestWithdrawn } from './events';
import { requestKind, requestSeries } from './kinds';
import { notifyForYou, notifyManagerOfNotice } from './notices';
import { noticeReach } from './reach';
import { TIME_OFF_REQUEST_TYPE } from './request-type';
import { timeOffRequest } from './schema';

/** The category and type facts of a case about a type whose visibility is dates only. */
const UNDISCLOSED = 'undisclosed';

export interface RequestInput {
  /** Absent: the viewer's own single active relationship. */
  readonly relationshipId?: Id | null;
  readonly absenceTypeCode: string;
  readonly periods: readonly PeriodInput[];
  readonly note?: string | null;
}

export interface RequestResult {
  readonly id: Id;
  readonly number: string;
  readonly state: RequestRow['state'];
  readonly version: number;
}

type Acting = Awaited<ReturnType<typeof actingFor>>;

const resultOf = (row: RequestRow): RequestResult => ({ id: row.id, number: row.number, state: row.state, version: row.version });

const subjectOf = (row: RequestRow) => ({ kind: requestKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

const aboutOf = (row: RequestRow) => ({ requestId: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

const noteOf = (note: string | null | undefined): string | null => note?.trim() || null;

async function entityToday(ctx: CommandContext, legalEntityId: Id): Promise<LocalDate> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return today(ctx.clock, entity.timeZone);
}

function requestable(checked: CheckedPeriods): void {
  if (checked.type.protected || checked.type.requestMode === 'notification') throw refuse('invalid_input', 'use_notice', ['absenceTypeCode']);
  if (checked.type.requestMode !== 'approval') throw refuse('invalid_input', 'type_not_requestable', ['absenceTypeCode']);
}

function eqId(ctx: CommandContext, id: Id) {
  return and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.id, id));
}

/** A new request row with its periods, numbered from the `time-off.request` series, and its audit event. */
async function insertRequest(ctx: CommandContext, input: {
  id?: Id | null;
  relationship: RelationshipAnchors;
  checked: CheckedPeriods;
  kind: 'request' | 'notice';
  state: RequestRow['state'];
  note: string | null;
  acting: Acting;
}): Promise<RequestRow> {
  const on = await entityToday(ctx, input.relationship.legalEntityId);
  const number = await nextNumber(ctx, requestSeries, { year: LocalDate.parts(on).year });
  const [row] = await ctx.tx.insert(timeOffRequest).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    number,
    relationshipId: input.relationship.id,
    personId: input.relationship.personId,
    legalEntityId: input.relationship.legalEntityId,
    absenceTypeCode: input.checked.type.code,
    shownTypeCode: shownCodeOf(input.checked.type),
    kind: input.kind,
    state: input.state,
    quantity: input.checked.quantity,
    unit: input.checked.type.unit,
    quantityAssumed: input.checked.assumed,
    note: input.note,
    requestedBy: input.acting.requestedBy,
    requesterPersonId: input.acting.requesterPersonId,
    requesterUserId: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
  }).returning();
  const periodIds = await writePeriods(ctx, row!.id, input.checked.periods);
  await recordAuditEvent(ctx, {
    action: input.kind === 'notice' ? 'time-off.request.notice_given' : 'time-off.request.drafted',
    subject: subjectOf(row!),
    changes: [
      { table: timeOffRequest, id: row!.id, fields: [timeOffRequest.kind, timeOffRequest.absenceTypeCode, timeOffRequest.quantity, timeOffRequest.requestedBy] },
      ...periodChanges(periodIds),
    ],
  });
  return row!;
}

/** Holds the quantity, opens (or amends) the case, and moves the request to `pending`. `withCase: false` is the demo's path for a request it decides itself. */
async function send(ctx: CommandContext, row: RequestRow, checked: CheckedPeriods, options: { withCase?: boolean } = {}): Promise<RequestRow> {
  const startsOn = firstDay(checked.periods);
  const endsOn = lastDay(checked.periods);
  const on = await entityToday(ctx, row.legalEntityId);
  const draw = await checkDraw(ctx, { relationshipId: row.relationshipId, absenceTypeCode: row.absenceTypeCode, quantity: checked.quantity, on: startsOn, excludeRequestId: row.id });
  const blackout = await crossesBlackout(ctx, { relationshipId: row.relationshipId, checked });
  await reserve(ctx, { relationshipId: row.relationshipId, absenceTypeCode: row.absenceTypeCode, requestId: row.id, quantity: checked.quantity, startsOn });
  const revision = row.revision + 1;
  const opened = options.withCase === false
    ? null
    : await openCase(ctx, {
        requestType: TIME_OFF_REQUEST_TYPE,
        subject: { kind: requestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
        revision: String(revision),
        facts: {
          legal_entity: row.legalEntityId,
          // A type whose visibility is dates only stays out of the case, which approvers read.
          category: shownCodeOf(checked.type) ? checked.type.category : UNDISCLOSED,
          type: shownCodeOf(checked.type) ?? UNDISCLOSED,
          quantity: Number(checked.quantity),
          unit: checked.type.unit,
          days_until_start: LocalDate.daysBetween(on, startsOn),
          requested_by: row.requestedBy,
          exceeds_balance: draw.state === 'allocated' && Quantity.isPositive(draw.negative),
          is_retroactive: LocalDate.compare(startsOn, on) < 0,
          crosses_blackout: blackout,
          touches_lock: false,
          worker_choice: false,
        },
        requesterPersonId: row.requesterPersonId ?? row.personId,
      });
  if (opened?.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_approver');
  const [updated] = await ctx.tx.update(timeOffRequest)
    .set({ state: 'pending', revision, approvalCaseId: opened ? opened.caseId : null, submittedAt: ctx.clock.now(), quantity: checked.quantity, quantityAssumed: checked.assumed, version: row.version + 1 })
    .where(eqId(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.request.submitted',
    subject: subjectOf(updated!),
    changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.state, timeOffRequest.revision, timeOffRequest.quantity] }],
  });
  await publish(ctx, requestSubmitted, {
    subject: { kind: requestKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn, revision },
  });
  if (row.requestedBy !== 'self') await notifyForYou(ctx, aboutOf(row), { startsOn, endsOn, revision });
  return updated!;
}

/** A new request in `draft`, or sent at once with `submit`. */
export const draftRequest = defineCommand('time-off.draftRequest', async (ctx, input: RequestInput & { submit?: boolean; id?: Id | null }): Promise<RequestResult> => {
  const relationship = await relationshipFor(ctx, input.relationshipId);
  const acting = await actingFor(ctx, relationship);
  const checked = await checkPeriods(ctx, { relationship, absenceTypeCode: input.absenceTypeCode, periods: input.periods });
  requestable(checked);
  const row = await insertRequest(ctx, { id: input.id ?? null, relationship, checked, kind: 'request', state: 'draft', note: noteOf(input.note), acting });
  return resultOf(input.submit ? await send(ctx, row, checked) : row);
});

/** Changes a draft or a returned request (`If-Match`). */
export const updateRequest = defineCommand('time-off.updateRequest', async (ctx, input: RequestInput & { requestId: Id }): Promise<RequestResult> => {
  const { row } = await loadRequest(ctx, input.requestId, { lock: true });
  const relationship = await anchorsOf(ctx, row.relationshipId);
  await actingFor(ctx, relationship);
  ctx.expectVersion(row.version);
  if (!may('edit', row.state)) throw refuse('domain_rule_violated', 'not_editable');
  const checked = await checkPeriods(ctx, { relationship, absenceTypeCode: input.absenceTypeCode, periods: input.periods, excludeRequestId: row.id });
  requestable(checked);
  const periodIds = await writePeriods(ctx, row.id, checked.periods);
  const [updated] = await ctx.tx.update(timeOffRequest)
    .set({
      absenceTypeCode: checked.type.code,
      shownTypeCode: shownCodeOf(checked.type),
      quantity: checked.quantity,
      unit: checked.type.unit,
      quantityAssumed: checked.assumed,
      note: noteOf(input.note),
      version: row.version + 1,
    })
    .where(eqId(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.request.changed',
    subject: subjectOf(updated!),
    changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.absenceTypeCode, timeOffRequest.quantity, timeOffRequest.note] }, ...periodChanges(periodIds)],
  });
  return resultOf(updated!);
});

/** Sends a draft, or a returned request again with a new revision (`If-Match`). */
export const submitRequest = defineCommand('time-off.submitRequest', async (ctx, input: { requestId: Id }): Promise<RequestResult> => {
  const { row, periods } = await loadRequest(ctx, input.requestId, { lock: true });
  const relationship = await anchorsOf(ctx, row.relationshipId);
  await actingFor(ctx, relationship);
  ctx.expectVersion(row.version);
  if (!may('submit', row.state)) throw refuse('domain_rule_violated', 'not_submittable');
  const checked = await checkPeriods(ctx, { relationship, absenceTypeCode: row.absenceTypeCode, periods: periods.map(periodOf), excludeRequestId: row.id });
  requestable(checked);
  await writePeriods(ctx, row.id, checked.periods);
  return resultOf(await send(ctx, row, checked));
});

async function withdraw(ctx: CommandContext, row: RequestRow, periods: readonly { startsOn: LocalDate; endsOn: LocalDate }[], reason: string | null): Promise<RequestRow> {
  const [updated] = await ctx.tx.update(timeOffRequest)
    .set({ state: 'withdrawn', resolvedAt: ctx.clock.now(), endReason: reason, version: row.version + 1 })
    .where(eqId(ctx, row.id))
    .returning();
  await release(ctx, { requestId: row.id, silent: true });
  if (row.approvalCaseId && row.state === 'pending') await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'time-off.request.withdrawn' });
  await recordAuditEvent(ctx, {
    action: 'time-off.request.withdrawn',
    subject: subjectOf(updated!),
    ...(reason ? { reason } : {}),
    changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.state] }],
  });
  if (periods.length > 0) {
    await publish(ctx, requestWithdrawn, {
      subject: { kind: requestKind, id: row.id },
      legalEntityId: row.legalEntityId,
      data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn: firstDay(periods), endsOn: lastDay(periods) },
    });
  }
  return updated!;
}

/** The requester takes a request back; the reservation is released and the case cancelled. */
export const withdrawRequest = defineCommand('time-off.withdrawRequest', async (ctx, input: { requestId: Id; reason?: string | null }): Promise<RequestResult> => {
  const { row, periods } = await loadRequest(ctx, input.requestId, { lock: true });
  await actingFor(ctx, await anchorsOf(ctx, row.relationshipId));
  ctx.expectVersion(row.version);
  if (!may('withdraw', row.state)) throw refuse('domain_rule_violated', 'not_withdrawable');
  return resultOf(await withdraw(ctx, row, periods, noteOf(input.reason)));
});

/** Cancels an approved request's Absences and returns their consumption to the lots it came from. */
async function cancelApproved(ctx: CommandContext, row: RequestRow, periods: readonly { startsOn: LocalDate; endsOn: LocalDate }[], reason: string): Promise<RequestRow> {
  for (const absenceId of row.absenceIds) await cancelAbsence(ctx, { absenceId, reason });
  await reverse(ctx, { relationshipId: row.relationshipId, segmentIds: row.segmentIds, reason });
  const [updated] = await ctx.tx.update(timeOffRequest)
    .set({ state: 'cancelled', resolvedAt: ctx.clock.now(), endReason: reason, version: row.version + 1 })
    .where(eqId(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.request.cancelled',
    subject: subjectOf(updated!),
    reason,
    changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.state] }],
  });
  await publish(ctx, requestCancelled, {
    subject: { kind: requestKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn: firstDay(periods), endsOn: lastDay(periods), absenceIds: [...row.absenceIds] },
  });
  return updated!;
}

/** Cancels an approved request that has not started: its Absences go, their days return to the lots. */
export const cancelRequest = defineCommand('time-off.cancelRequest', async (ctx, input: { requestId: Id; reason: string }): Promise<RequestResult> => {
  const { row, periods } = await loadRequest(ctx, input.requestId, { lock: true });
  await actingFor(ctx, await anchorsOf(ctx, row.relationshipId));
  ctx.expectVersion(row.version);
  if (!may('cancel', row.state) || row.kind !== 'request') throw refuse('domain_rule_violated', 'not_cancellable');
  const reason = noteOf(input.reason);
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const on = await entityToday(ctx, row.legalEntityId);
  if (!cancellableOn(periods, on)) throw refuse('domain_rule_violated', 'already_started');
  return resultOf(await cancelApproved(ctx, row, periods, reason));
});

/**
 * A notice of a protected type: no Approval Case. The Absence is recorded as `reported`, to be
 * confirmed by HR with the evidence; the line manager is told the dates, never the type.
 */
export const giveNotice = defineCommand('time-off.giveNotice', async (ctx, input: RequestInput & { id?: Id | null }): Promise<RequestResult> => {
  const relationship = await relationshipFor(ctx, input.relationshipId);
  const acting = await actingFor(ctx, relationship);
  const checked = await checkPeriods(ctx, { relationship, absenceTypeCode: input.absenceTypeCode, periods: input.periods });
  if (!checked.type.protected && checked.type.requestMode !== 'notification') throw refuse('invalid_input', 'use_request', ['absenceTypeCode']);
  if (checked.type.requestMode === 'hr_only' || checked.type.requestMode === 'none') throw refuse('invalid_input', 'type_not_requestable', ['absenceTypeCode']);
  const on = await entityToday(ctx, relationship.legalEntityId);
  const startsOn = firstDay(checked.periods);
  const endsOn = lastDay(checked.periods);
  if (acting.requestedBy !== 'hr' && startsOn < on) {
    const reach = await noticeReach(ctx, { relationshipId: relationship.id, on, requestedBy: acting.requestedBy });
    if (startsOn < reach.earliest) throw refuse('domain_rule_violated', 'notice_too_old', ['periods'], { days: reach.days });
  }
  const row = await insertRequest(ctx, { id: input.id ?? null, relationship, checked, kind: 'notice', state: 'approved', note: noteOf(input.note), acting });
  const written = await recordAbsences(ctx, {
    relationshipId: relationship.id,
    typeCode: checked.type.code,
    periods: checked.periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart, startTime: period.startTime ?? null, endTime: period.endTime ?? null })),
    state: 'reported',
    origin: 'notice',
    originRef: row.id,
    note: row.note,
  });
  const [updated] = await ctx.tx.update(timeOffRequest)
    .set({ fulfilment: 'done', submittedAt: ctx.clock.now(), resolvedAt: ctx.clock.now(), absenceIds: [...written.absenceIds], segmentIds: written.segments.map(segment => segment.id), version: row.version + 1 })
    .where(eqId(ctx, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.request.notice_recorded',
    subject: subjectOf(updated!),
    changes: [{ table: timeOffRequest, id: row.id, fields: [timeOffRequest.fulfilment, timeOffRequest.absenceIds] }],
  });
  const manager = await people(ctx).managerOf(ctx, { relationshipId: relationship.id, on });
  if (manager.relationshipId) {
    const facts = await people(ctx).employment(ctx, { relationshipId: manager.relationshipId });
    if (facts) await notifyManagerOfNotice(ctx, aboutOf(row), facts.personId, { startsOn, endsOn });
  }
  return resultOf(updated!);
});

/** What the demo seeds: a request of the worker's own, left in a state through the group's write path. */
export interface DemoRequestInput {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly absenceTypeCode: string;
  readonly periods: readonly PeriodInput[];
  readonly note: string | null;
  readonly state: 'draft' | 'pending' | 'returned' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';
  readonly reason?: string | null;
}

/**
 * The demo's request: created as the worker's own and moved to its state. A pending request has a
 * real Approval Case; a decided one is decided through the same effect the case runs, with no case
 * of its own (the demo context is no approver).
 */
export async function seedRequest(ctx: CommandContext, input: DemoRequestInput): Promise<Id> {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  const checked = await checkPeriods(ctx, { relationship, absenceTypeCode: input.absenceTypeCode, periods: input.periods });
  const row = await insertRequest(ctx, { id: input.id, relationship, checked, kind: 'request', state: 'draft', note: input.note, acting: { requestedBy: 'self', requesterPersonId: null } });
  if (input.state === 'draft') return row.id;
  const decided = input.state !== 'pending' && input.state !== 'withdrawn';
  const sent = await send(ctx, row, checked, { withCase: !decided });
  if (input.state === 'pending') return row.id;
  const { periods } = await loadRequest(ctx, row.id, { lock: true });
  if (input.state === 'withdrawn') {
    await withdraw(ctx, sent, periods, input.reason ?? null);
    return row.id;
  }
  await applyResolution(ctx, {
    caseId: row.id,
    requestType: TIME_OFF_REQUEST_TYPE,
    subject: { kind: requestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    members: null,
    revision: String(sent.revision),
    facts: {},
    state: input.state === 'cancelled' ? 'approved' : input.state,
  });
  if (input.state === 'cancelled') {
    const { row: approved } = await loadRequest(ctx, row.id, { lock: true });
    await cancelApproved(ctx, approved, periods, input.reason ?? 'Cancelado');
  }
  return row.id;
}
