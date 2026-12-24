/**
 * Changes to an approved request (ADR 0030). Both are Time Off Requests of their own that name the
 * original, which stays in force until they resolve; only one change may wait on a request at a
 * time, and only before the request starts (during an absence only HR acts, through
 * `interruptAbsence` or `changeAbsence`; after its end only a Correction).
 *
 * - `amendRequest`: other periods for an approved request (kind `amendment`, Request Type
 *   `time-off.amendment`). While it waits, only the extra quantity is held on the lots, since the
 *   original's days are already consumed. Approval, in the deciding transaction: the original's
 *   Absences are cancelled and their days returned, the amended Absences are written and consume,
 *   the amendment is `approved` and the original `cancelled` as amended.
 * - `requestCancellation`: the worker cancels their own request at once when no Formality of it
 *   was completed (authorized under the area's `huvela.time_off.request`); anyone else, or after a
 *   completed Formality, asks through a request of kind `cancellation` (Request Type
 *   `time-off.cancellation`) whose approval cancels the Absences and returns their days. Their open
 *   Formalities become not applicable through the Formalities' own reaction to the cancellation.
 *
 * A waiting change is withdrawn with the requests group's `withdrawRequest`. Both take `If-Match`
 * on the original.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { type Resolution, openCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { nextNumber } from '../../../../kernel/numbering';
import { publish } from '../../../../kernel/outbox';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate, today } from '../../../../kernel/time';
import { cancel as cancelAbsence, record as recordAbsences, typeFacts } from '../../entitlements/absence-core';
import { followAbsence } from '../../entitlements/adjustments/follow';
import { Quantity } from '../../entitlements/domain/quantity';
import { anchorsOf } from '../../entitlements/lots';
import { checkDraw, consume, release, reserve } from '../../entitlements/reservations';
import { timeOffFormality } from '../../formalities/schema';
import { reserveCompensatory } from '../../absences/handoffs/compensatory';
import { resolveAbsenceType } from '../../types';
import { crossesBlackout } from '../blackout';
import {
  type CheckedPeriods, type PeriodInput, type PeriodRow, type RequestRow, actingFor, checkCollisions, firstDay, lastDay, loadRequest, periodChanges, periodOf, shownCodeOf,
  writePeriods,
} from '../common';
import { cancellableOn, outcomeApplies } from '../domain/lifecycle';
import { requestCancelled, requestResolved, requestSubmitted } from '../events';
import { requestKind, requestSeries } from '../kinds';
import { notifyDecided, notifyForYou } from '../notices';
import { timeOffRequest } from '../schema';
import { refuse } from './errors';
import { checkAmendedPeriods } from './periods';

export const AMENDMENT_TYPE = 'time-off.amendment';
export const CANCELLATION_TYPE = 'time-off.cancellation';

/** The end reasons of an original a change retired (copy keys). */
export const AMENDED = 'huvela.time_off_changes.end_reasons.amended';
export const CANCELLED_BY_REQUEST = 'huvela.time_off_changes.end_reasons.cancelled_by_request';

/** The category and type facts of a case about a type whose visibility is dates only (as a request's). */
const UNDISCLOSED = 'undisclosed';

export interface ChangeResult {
  readonly id: Id;
  readonly number: string;
  readonly kind: RequestRow['kind'];
  readonly state: RequestRow['state'];
  readonly version: number;
  /** The request it changes; `null` when the original itself was cancelled at once. */
  readonly originalRequestId: Id | null;
}

const resultOf = (row: RequestRow): ChangeResult => ({ id: row.id, number: row.number, kind: row.kind, state: row.state, version: row.version, originalRequestId: row.originalRequestId });

const subjectOf = (row: RequestRow) => ({ kind: requestKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId });

const aboutOf = (row: RequestRow) => ({ requestId: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId });

const whereId = (ctx: CommandContext, id: Id) => and(eq(timeOffRequest.organizationId, ctx.organization.id), eq(timeOffRequest.id, id));

type Acting = Awaited<ReturnType<typeof actingFor>>;

async function entityToday(ctx: CommandContext, legalEntityId: Id): Promise<LocalDate> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return today(ctx.clock, entity.timeZone);
}

/** The original, locked: an approved request that has not started and has no other change waiting. */
async function openOriginal(ctx: CommandContext, requestId: Id): Promise<{ row: RequestRow; periods: PeriodRow[]; acting: Acting; on: LocalDate }> {
  const { row, periods } = await loadRequest(ctx, requestId, { lock: true });
  const acting = await actingFor(ctx, await anchorsOf(ctx, row.relationshipId));
  ctx.expectVersion(row.version);
  if (row.state !== 'approved' || row.kind !== 'request') throw refuse('domain_rule_violated', 'not_changeable');
  const on = await entityToday(ctx, row.legalEntityId);
  if (!cancellableOn(periods, on)) throw refuse('domain_rule_violated', 'already_started');
  const waiting = await ctx.tx.select({ id: timeOffRequest.id }).from(timeOffRequest)
    .where(and(
      eq(timeOffRequest.organizationId, ctx.organization.id),
      eq(timeOffRequest.originalRequestId, row.id),
      inArray(timeOffRequest.state, ['draft', 'pending', 'returned']),
    ))
    .limit(1);
  if (waiting.length > 0) throw refuse('domain_rule_violated', 'change_waiting');
  return { row, periods, acting, on };
}

/** The facts of the change's case: a time-off request's, on the changed periods. */
function routeFacts(input: { original: RequestRow; requestedBy: RequestRow['requestedBy']; checked: CheckedPeriods; on: LocalDate; exceeds: boolean; blackout: boolean }) {
  const startsOn = firstDay(input.checked.periods);
  const shown = shownCodeOf(input.checked.type);
  return {
    legal_entity: input.original.legalEntityId,
    category: shown ? input.checked.type.category : UNDISCLOSED,
    type: shown ?? UNDISCLOSED,
    quantity: Number(input.checked.quantity),
    unit: input.checked.type.unit,
    days_until_start: LocalDate.daysBetween(input.on, startsOn),
    requested_by: input.requestedBy,
    exceeds_balance: input.exceeds,
    is_retroactive: LocalDate.compare(startsOn, input.on) < 0,
    crosses_blackout: input.blackout,
    touches_lock: false,
    worker_choice: false,
  };
}

/** A new change row naming the original, pending, with its periods, its case opened. */
async function insertChange(ctx: CommandContext, input: {
  id?: Id | null;
  original: RequestRow;
  kind: 'amendment' | 'cancellation';
  checked: CheckedPeriods;
  note: string | null;
  acting: Acting;
  on: LocalDate;
  requestType: string;
  exceeds: boolean;
}): Promise<{ row: RequestRow; periodIds: readonly Id[] }> {
  const number = await nextNumber(ctx, requestSeries, { year: LocalDate.parts(input.on).year });
  const [inserted] = await ctx.tx.insert(timeOffRequest).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    number,
    relationshipId: input.original.relationshipId,
    personId: input.original.personId,
    legalEntityId: input.original.legalEntityId,
    absenceTypeCode: input.original.absenceTypeCode,
    shownTypeCode: input.original.shownTypeCode,
    kind: input.kind,
    state: 'pending',
    quantity: input.checked.quantity,
    unit: input.original.unit,
    quantityAssumed: input.checked.assumed,
    note: input.note,
    originalRequestId: input.original.id,
    revision: 1,
    requestedBy: input.acting.requestedBy,
    requesterPersonId: input.acting.requesterPersonId,
    requesterUserId: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    submittedAt: ctx.clock.now(),
  }).returning();
  if (!inserted) throw new Error('time-off: the change request was not written');
  const periodIds = await writePeriods(ctx, inserted.id, input.checked.periods);
  // A change's new dates meet the Blackout Periods as a new request's do; a cancellation places none.
  const blackout = input.kind === 'amendment' && await crossesBlackout(ctx, { relationshipId: input.original.relationshipId, checked: input.checked });
  const facts = routeFacts({ original: input.original, requestedBy: input.acting.requestedBy, checked: input.checked, on: input.on, exceeds: input.exceeds, blackout });
  const opened = await openCase(ctx, {
    requestType: input.requestType,
    subject: { kind: requestKind, id: inserted.id, personId: inserted.personId, relationshipId: inserted.relationshipId, legalEntityId: inserted.legalEntityId },
    revision: String(inserted.revision),
    facts,
    requesterPersonId: inserted.requesterPersonId ?? inserted.personId,
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_approver');
  const [row] = await ctx.tx.update(timeOffRequest).set({ approvalCaseId: opened.caseId }).where(whereId(ctx, inserted.id)).returning();
  return { row: row ?? inserted, periodIds };
}

async function announce(ctx: CommandContext, row: RequestRow, periods: CheckedPeriods['periods'], action: string, reason: string | null, periodIds: readonly Id[]): Promise<void> {
  await recordAuditEvent(ctx, {
    action,
    subject: subjectOf(row),
    ...(reason ? { reason } : {}),
    changes: [
      { table: timeOffRequest, id: row.id, fields: [timeOffRequest.kind, timeOffRequest.originalRequestId, timeOffRequest.quantity, timeOffRequest.state] },
      ...periodChanges(periodIds),
    ],
  });
  const startsOn = firstDay(periods);
  const endsOn = lastDay(periods);
  await publish(ctx, requestSubmitted, {
    subject: { kind: requestKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn, revision: row.revision },
  });
  if (row.requestedBy !== 'self') await notifyForYou(ctx, aboutOf(row), { startsOn, endsOn, revision: row.revision });
}

const samePeriods = (a: readonly PeriodRow[], b: CheckedPeriods['periods']): boolean =>
  a.length === b.length && a.every((period, index) => {
    const other = b[index];
    return other !== undefined && period.startsOn === other.startsOn && period.endsOn === other.endsOn && period.dayPart === other.dayPart
      && (period.startTime ?? null) === (other.startTime ?? null) && (period.endTime ?? null) === (other.endTime ?? null);
  });

export interface AmendInput {
  readonly requestId: Id;
  readonly periods: readonly PeriodInput[];
  readonly note?: string | null;
}

/** Asks for other periods for an approved request (`If-Match` on it); the original stays in force until the amendment resolves. */
export const amendRequest = defineCommand('time-off.amendRequest', async (ctx, input: AmendInput & { id?: Id | null }): Promise<ChangeResult> => {
  const { row: original, periods: originalPeriods, acting, on } = await openOriginal(ctx, input.requestId);
  return amend(ctx, { ...input, original, originalPeriods, acting, on });
});

async function amend(ctx: CommandContext, input: AmendInput & { id?: Id | null; original: RequestRow; originalPeriods: readonly PeriodRow[]; acting: Acting; on: LocalDate }): Promise<ChangeResult> {
  const { original, acting, on } = input;
  const relationship = await anchorsOf(ctx, original.relationshipId);
  const startsOn = input.periods.length > 0 ? firstDay(input.periods) : on;
  const type = await typeFacts(ctx, { code: original.absenceTypeCode, legalEntityId: original.legalEntityId, on: startsOn });
  if (!type || !type.active || type.requestMode !== 'approval') throw refuse('invalid_input', 'type_not_requestable', ['periods']);
  const checked = await checkAmendedPeriods(ctx, {
    relationship,
    type,
    periods: input.periods,
    exceptAbsenceIds: original.absenceIds,
    exceptRequestIds: [original.id],
  });
  if (LocalDate.compare(firstDay(checked.periods), on) < 0) throw refuse('invalid_input', 'retroactive', ['periods']);
  if (samePeriods(input.originalPeriods, checked.periods)) throw refuse('invalid_input', 'nothing_changed', ['periods']);
  const extra = Quantity.minus(checked.quantity, original.quantity);
  const startsAt = firstDay(checked.periods);
  const draw = Quantity.isPositive(extra)
    ? await checkDraw(ctx, { relationshipId: original.relationshipId, absenceTypeCode: original.absenceTypeCode, quantity: extra, on: startsAt })
    : null;
  const { row, periodIds } = await insertChange(ctx, {
    id: input.id ?? null,
    original,
    kind: 'amendment',
    checked,
    note: input.note?.trim() || null,
    acting,
    on,
    requestType: AMENDMENT_TYPE,
    exceeds: draw?.state === 'allocated' && Quantity.isPositive(draw.negative),
  });
  // Only the extra quantity is held: the original's days are consumed until the amendment is approved.
  if (draw) await reserve(ctx, { relationshipId: row.relationshipId, absenceTypeCode: row.absenceTypeCode, requestId: row.id, quantity: extra, startsOn: startsAt });
  await announce(ctx, row, checked.periods, 'time-off.request.amendment_requested', null, periodIds);
  return resultOf(row);
}

export interface CancellationInput {
  readonly requestId: Id;
  readonly reason: string;
}

/**
 * Cancels an approved request that has not started (`If-Match` on it): at once when the worker
 * cancels their own and no Formality of it was completed, otherwise as a routed cancellation.
 */
export const requestCancellation = defineCommand('time-off.requestCancellation', async (ctx, input: CancellationInput): Promise<ChangeResult> => {
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const { row: original, periods, acting, on } = await openOriginal(ctx, input.requestId);
  const completed = original.absenceIds.length === 0
    ? []
    : await ctx.tx.select({ id: timeOffFormality.id }).from(timeOffFormality)
        .where(and(eq(timeOffFormality.organizationId, ctx.organization.id), inArray(timeOffFormality.absenceId, [...original.absenceIds]), eq(timeOffFormality.state, 'done')))
        .limit(1);
  if (acting.requestedBy === 'self' && completed.length === 0) {
    return resultOf(await retireOriginal(ctx, original, periods, { endReason: reason, auditReason: reason }));
  }
  const type = await typeFacts(ctx, { code: original.absenceTypeCode, legalEntityId: original.legalEntityId, on: firstDay(periods) });
  if (!type) throw refuse('invalid_input', 'type_not_requestable');
  const checked: CheckedPeriods = { type, periods: periods.map(period => ({ ...periodOf(period), quantity: period.quantity })), quantity: original.quantity, assumed: original.quantityAssumed };
  const { row, periodIds } = await insertChange(ctx, { original, kind: 'cancellation', checked, note: reason, acting, on, requestType: CANCELLATION_TYPE, exceeds: false });
  await announce(ctx, row, checked.periods, 'time-off.request.cancellation_requested', reason, periodIds);
  return resultOf(row);
});

// ---------------------------------------------------------------------------------------------
// Effects, in the deciding transaction

/** Cancels the original's Absences, returns their days, and closes the original as `cancelled`. */
async function retireOriginal(ctx: CommandContext, original: RequestRow, periods: readonly PeriodRow[], reasons: { endReason: string; auditReason: string }): Promise<RequestRow> {
  for (const absenceId of original.absenceIds) {
    await cancelAbsence(ctx, { absenceId, reason: reasons.auditReason });
    await followAbsence(ctx, { absenceId, reason: reasons.auditReason });
  }
  const [updated] = await ctx.tx.update(timeOffRequest)
    .set({ state: 'cancelled', resolvedAt: ctx.clock.now(), endReason: reasons.endReason, version: original.version + 1 })
    .where(whereId(ctx, original.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.request.cancelled',
    subject: subjectOf(original),
    reason: reasons.auditReason,
    changes: [{ table: timeOffRequest, id: original.id, fields: [{ column: timeOffRequest.state, from: original.state, to: 'cancelled' }, timeOffRequest.endReason] }],
  });
  await publish(ctx, requestCancelled, {
    subject: { kind: requestKind, id: original.id },
    legalEntityId: original.legalEntityId,
    data: { requestId: original.id, relationshipId: original.relationshipId, legalEntityId: original.legalEntityId, startsOn: firstDay(periods), endsOn: lastDay(periods), absenceIds: [...original.absenceIds] },
  });
  return updated!;
}

/** Writes the amended Absences, consuming what the amendment held first and then the lots. */
async function writeAmended(ctx: CommandContext, row: RequestRow, periods: readonly PeriodRow[]): Promise<{ absenceIds: readonly Id[]; segmentIds: readonly Id[] }> {
  await checkCollisions(ctx, row.relationshipId, periods.map(periodOf), row.id);
  const written = await recordAbsences(ctx, {
    relationshipId: row.relationshipId,
    typeCode: row.absenceTypeCode,
    periods: periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart, startTime: period.startTime, endTime: period.endTime })),
    state: 'confirmed',
    origin: 'request',
    originRef: row.id,
    note: row.note,
  });
  const type = await resolveAbsenceType(ctx, { code: row.absenceTypeCode, legalEntityId: row.legalEntityId, on: firstDay(periods) });
  for (const [index, absence] of written.absences.entries()) {
    const period = periods[index];
    if (type.attributes.category === 'compensatory' && period) {
      await reserveCompensatory(ctx, { relationshipId: row.relationshipId, absenceId: absence.absenceId, period: periodOf(period) });
      continue;
    }
    await consume(ctx, {
      relationshipId: row.relationshipId,
      absenceTypeCode: row.absenceTypeCode,
      absenceId: absence.absenceId,
      requestId: row.id,
      segments: absence.segments.map(segment => ({ id: segment.id, startsOn: segment.startsOn, quantity: Quantity.is(segment.quantity) ? Quantity.parse(segment.quantity) : Quantity.zero })),
    });
  }
  return { absenceIds: written.absenceIds, segmentIds: written.segments.map(segment => segment.id) };
}

/** The effect of a decided amendment or cancellation. An outcome about an older revision, or a change no longer pending, changes nothing. */
export async function applyChangeResolution(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const { row, periods } = await loadRequest(ctx, resolution.subject.id as Id, { lock: true });
  if (!outcomeApplies(row.state, row.revision, resolution.revision)) return;
  if (!row.originalRequestId) throw refuse('domain_rule_violated', 'not_a_change');
  const startsOn = firstDay(periods);
  const endsOn = lastDay(periods);

  if (resolution.state === 'approved') {
    const { row: original, periods: originalPeriods } = await loadRequest(ctx, row.originalRequestId, { lock: true });
    if (original.state !== 'approved') throw refuse('domain_rule_violated', 'original_moved');
    const reason = row.kind === 'amendment' ? AMENDED : CANCELLED_BY_REQUEST;
    await retireOriginal(ctx, original, originalPeriods, { endReason: reason, auditReason: reason });
    const written = row.kind === 'amendment' ? await writeAmended(ctx, row, periods) : { absenceIds: [], segmentIds: [] };
    await ctx.tx.update(timeOffRequest)
      .set({ state: 'approved', fulfilment: 'done', resolvedAt: ctx.clock.now(), absenceIds: [...written.absenceIds], segmentIds: [...written.segmentIds], version: row.version + 1 })
      .where(whereId(ctx, row.id));
    await recordAuditEvent(ctx, {
      action: `time-off.request.${row.kind}_approved`,
      subject: subjectOf(row),
      changes: [{ table: timeOffRequest, id: row.id, fields: [{ column: timeOffRequest.state, from: 'pending', to: 'approved' }, timeOffRequest.absenceIds] }],
    });
    await notifyDecided(ctx, aboutOf(row), { outcome: 'approved', startsOn, endsOn, revision: row.revision });
    await publish(ctx, requestResolved, {
      subject: { kind: requestKind, id: row.id },
      legalEntityId: row.legalEntityId,
      data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn, outcome: 'approved', absenceIds: [...written.absenceIds] },
    });
    return;
  }

  await release(ctx, { requestId: row.id, silent: true });
  // A returned change waits until it is withdrawn: there is no form to edit it, so the worker withdraws it and asks again.
  const next = resolution.state === 'rejected' ? 'rejected' : resolution.state === 'returned' ? 'returned' : 'withdrawn';
  await ctx.tx.update(timeOffRequest)
    .set({
      state: next,
      ...(next === 'returned' ? {} : { resolvedAt: ctx.clock.now() }),
      ...(next === 'withdrawn' ? { endReason: `huvela.time_off_requests.end_reasons.${resolution.state}` } : {}),
      version: row.version + 1,
    })
    .where(whereId(ctx, row.id));
  await recordAuditEvent(ctx, {
    action: `time-off.request.${row.kind}_${next}`,
    subject: subjectOf(row),
    changes: [{ table: timeOffRequest, id: row.id, fields: [{ column: timeOffRequest.state, from: 'pending', to: next }] }],
  });
  if (next === 'rejected' || next === 'returned') await notifyDecided(ctx, aboutOf(row), { outcome: next, startsOn, endsOn, revision: row.revision });
  await publish(ctx, requestResolved, {
    subject: { kind: requestKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { requestId: row.id, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, startsOn, endsOn, outcome: next, absenceIds: [] },
  });
}

/**
 * The demo's amendment: asked as the worker's own, with a real Approval Case, through the same
 * steps as `amendRequest` except the access check (the demo loader holds no Grant). Not exported
 * from the area.
 */
export async function seedAmendment(ctx: CommandContext, input: AmendInput & { id: Id }): Promise<ChangeResult | null> {
  const { row: original, periods } = await loadRequest(ctx, input.requestId, { lock: true });
  if (original.state !== 'approved' || original.kind !== 'request') return null;
  const on = await entityToday(ctx, original.legalEntityId);
  if (!cancellableOn(periods, on)) return null;
  return amend(ctx, { ...input, original, originalPeriods: periods, acting: { requestedBy: 'self', requesterPersonId: null }, on });
}
