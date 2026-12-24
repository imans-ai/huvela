/**
 * Balance adjustments and restorations (ADR 0031).
 *
 * - `requestBalanceAdjustment`: a holder of `huvela.time_off.balances_adjust` asks for a signed
 *   correction of one lot, with a reason. It is routed (Request Type `time-off.balance_adjustment`):
 *   by default another holder of the leave administrator profile in scope decides, the
 *   administrator profile being the fallback; the kernel never lets the preparer or the person it
 *   is about decide, and the sole-authority exception never applies. Approval posts one
 *   `adjustment` entry, keyed by the adjustment, in the deciding transaction; a policy or a regime
 *   never regenerates it. A rejection or a return closes it as `rejected` (it is asked again).
 * - `withdrawBalanceAdjustment`: a pending one is taken back (`If-Match`).
 * - `restoreExpired`: a quantity returned (by a cancellation, a shortening or a termination) to a
 *   lot already past its expiry is not usable until HR restores it. The restoration moves up to
 *   that quantity into a new `manual` lot of the same type, usable until the date HR gives: an
 *   `adjustment` out of the expired lot and a `grant` into the new one. Not routed: it only makes
 *   usable again what the ledger already shows as returned.
 * - Read `balanceAdjustments(ctx, { relationshipId?, state? })`: newest first, HR's, through a
 *   Grant of `huvela.time_off.view`.
 */
import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { type Resolution, cancelCase, defineRequestType, openCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { people } from '../../../../kernel/people-port';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate, today } from '../../../../kernel/time';
import { authorizeAbout, readAnchored } from '../access';
import { actorName } from '../actor';
import { LEAVE_ADMINISTRATOR } from '../defaults';
import { figuresOf } from '../domain/ledger';
import { Quantity } from '../domain/quantity';
import { entitlementChanged } from '../events';
import { lotKind } from '../kinds';
import { type LotRow, type RelationshipAnchors, anchorsOf, appendEntry, lockLots, lotsWithEntries, upsertLot } from '../lots';
import { timeOffLedgerEntry } from '../schema';
import { notFound, refuse } from './errors';
import { balanceAdjustmentKind } from './kinds';
import { type AdjustmentState, type BalanceAdjustmentRow, timeOffBalanceAdjustment } from './schema';

export const BALANCES_ADJUST: PermissionCode = 'huvela.time_off.balances_adjust';
export const BALANCE_ADJUSTMENT_TYPE = 'time-off.balance_adjustment';
export const ADJUSTMENTS_PAGE = '/huvela/time-off/adjustments';

const T = timeOffBalanceAdjustment;

const subjectOf = (row: Pick<BalanceAdjustmentRow, 'id' | 'personId' | 'legalEntityId' | 'relationshipId'>) => ({
  kind: balanceAdjustmentKind,
  id: row.id,
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  employmentRelationshipId: row.relationshipId,
});

const lotSubject = (lot: LotRow) => ({ kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId });

const whereId = (ctx: OperationContext, id: Id) => and(eq(T.organizationId, ctx.organization.id), eq(T.id, id));

async function load(ctx: OperationContext, id: Id): Promise<BalanceAdjustmentRow> {
  const [row] = await ctx.tx.select().from(T).where(whereId(ctx, id)).for('update');
  if (!row) throw notFound('time_off_balance_adjustment');
  return row;
}

/** The relationship, one of its lots and the Legal Entity's today, after the Grant was checked. */
async function lotOf(ctx: OperationContext, input: { relationshipId: Id; lotId: Id }): Promise<{ relationship: RelationshipAnchors; lot: LotRow; on: LocalDate }> {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  await authorizeAbout(ctx, { capability: BALANCES_ADJUST, relationship });
  const { rows } = await lotsWithEntries(ctx, { relationshipId: relationship.id });
  const lot = rows.find(row => row.id === input.lotId);
  if (!lot) throw notFound('time_off_entitlement_lot');
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  return { relationship, lot, on: today(ctx.clock, entity.timeZone) };
}

function parseQuantity(text: string): Quantity {
  const trimmed = text.trim();
  if (!Quantity.is(trimmed)) throw refuse('invalid_input', 'quantity_invalid', ['quantity']);
  return Quantity.parse(trimmed);
}

function reasonOf(text: string): string {
  const reason = text.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  return reason;
}

async function changed(ctx: CommandContext, lot: LotRow, effectiveOn: LocalDate): Promise<void> {
  await publish(ctx, entitlementChanged, {
    subject: { kind: lotKind, id: lot.id },
    legalEntityId: lot.legalEntityId,
    data: { relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId, lotId: lot.id, change: 'posted', effectiveOn },
  });
}

/** Posts an approved adjustment: one `adjustment` entry on the lot, keyed by the adjustment. */
async function post(ctx: CommandContext, row: BalanceAdjustmentRow): Promise<void> {
  await lockLots(ctx, row.relationshipId);
  const { rows } = await lotsWithEntries(ctx, { relationshipId: row.relationshipId });
  const lot = rows.find(item => item.id === row.lotId);
  if (!lot) throw refuse('domain_rule_violated', 'lot_gone');
  const entry = await appendEntry(ctx, { lot, kind: 'adjustment', quantity: row.quantity, effectiveOn: row.effectiveOn, reason: row.reason, idempotencyKey: `adjustment:${row.id}` });
  await ctx.tx.update(T).set({ state: 'posted', decidedAt: ctx.clock.now(), version: row.version + 1 }).where(whereId(ctx, row.id));
  await recordAuditEvent(ctx, {
    action: 'time-off.balance_adjustment.posted',
    subject: subjectOf(row),
    reason: row.reason,
    changes: [{ table: T, id: row.id, fields: [{ column: T.state, from: row.state, to: 'posted' }] }],
  });
  if (entry) {
    await recordAuditEvent(ctx, {
      action: 'time-off.ledger.adjusted',
      subject: lotSubject(lot),
      reason: row.reason,
      changes: [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity, timeOffLedgerEntry.effectiveOn] }],
    });
    await changed(ctx, lot, row.effectiveOn);
  }
}

/** The case's effect, in the deciding transaction. An outcome about an older revision, or a closed adjustment, changes nothing. */
async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const row = await load(ctx, resolution.subject.id as Id);
  if (row.state !== 'pending' || String(row.revision) !== resolution.revision) return;
  if (resolution.state === 'approved') {
    await post(ctx, row);
    return;
  }
  const next: AdjustmentState = resolution.state === 'rejected' || resolution.state === 'returned' ? 'rejected' : 'withdrawn';
  await ctx.tx.update(T).set({ state: next, decidedAt: ctx.clock.now(), version: row.version + 1 }).where(whereId(ctx, row.id));
  await recordAuditEvent(ctx, {
    action: `time-off.balance_adjustment.${next}`,
    subject: subjectOf(row),
    changes: [{ table: T, id: row.id, fields: [{ column: T.state, from: row.state, to: next }] }],
  });
}

/**
 * The Request Type of a balance adjustment: another holder of the leave administrator profile in
 * scope decides; the administrator profile is the fallback. Its facts are the Legal Entity, the
 * quantity, its unit and its direction; never a type, a health or a family fact.
 */
export const balanceAdjustmentType = defineRequestType({
  key: BALANCE_ADJUSTMENT_TYPE,
  labelKey: 'huvela.time_off_changes.request_types.balance_adjustment',
  subjectKind: 'time_off_balance_adjustment',
  facts: {
    legal_entity: 'legal_entity',
    quantity: 'number',
    unit: 'code',
    direction: 'code',
  },
  defaultRoute: {
    stages: [{
      key: 'leave_administrator',
      label: 'huvela.time_off_changes.stages.leave_administrator',
      approvers: [{ kind: 'profile_holders', profile: LEAVE_ADMINISTRATOR }],
      quorum: { kind: 'any' },
      due: { amount: 3, unit: 'business_days' },
      reminders: [2],
    }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
  },
  soleAuthority: false,
  link: () => ADJUSTMENTS_PAGE,
  onResolved,
});

export interface BalanceAdjustmentInput {
  readonly relationshipId: Id;
  readonly lotId: Id;
  /** Signed decimal in the lot's unit: `-2`, `1.5`. */
  readonly quantity: string;
  /** The day it counts from; the Legal Entity's today when left out. */
  readonly effectiveOn?: LocalDate | null;
  readonly reason: string;
}

export interface BalanceAdjustmentResult {
  readonly id: Id;
  readonly kind: BalanceAdjustmentRow['kind'];
  readonly state: AdjustmentState;
  readonly version: number;
}

const resultOf = (row: BalanceAdjustmentRow): BalanceAdjustmentResult => ({ id: row.id, kind: row.kind, state: row.state, version: row.version });

/** Asks for a signed correction of one lot and opens its case. */
export const requestBalanceAdjustment = defineCommand('time-off.requestBalanceAdjustment', async (ctx, input: BalanceAdjustmentInput & { id?: Id | null }): Promise<BalanceAdjustmentResult> => {
  const reason = reasonOf(input.reason);
  const quantity = parseQuantity(input.quantity);
  if (Quantity.isZero(quantity)) throw refuse('invalid_input', 'quantity_zero', ['quantity']);
  const { relationship, lot, on } = await lotOf(ctx, input);
  const [row] = await ctx.tx.insert(T).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    relationshipId: relationship.id,
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    lotId: lot.id,
    absenceTypeCode: lot.absenceTypeCode,
    kind: 'adjustment',
    state: 'pending',
    quantity,
    effectiveOn: input.effectiveOn ? LocalDate.parse(input.effectiveOn) : on,
    reason,
    requestedBy: actorName(ctx),
  }).returning();
  if (!row) throw new Error('time-off: the adjustment was not written');
  const opened = await openCase(ctx, {
    requestType: BALANCE_ADJUSTMENT_TYPE,
    subject: { kind: balanceAdjustmentKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    revision: String(row.revision),
    facts: { legal_entity: row.legalEntityId, quantity: Number(quantity), unit: lot.unit, direction: Quantity.isNegative(quantity) ? 'decrease' : 'increase' },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_approver');
  const [updated] = await ctx.tx.update(T).set({ approvalCaseId: opened.caseId }).where(whereId(ctx, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'time-off.balance_adjustment.requested',
    subject: subjectOf(row),
    reason,
    changes: [{ table: T, id: row.id, fields: [T.lotId, T.quantity, T.effectiveOn, T.state] }],
  });
  return resultOf(updated ?? row);
});

/** Takes a pending adjustment back (`If-Match`); its case is cancelled. */
export const withdrawBalanceAdjustment = defineCommand('time-off.withdrawBalanceAdjustment', async (ctx, input: { adjustmentId: Id }): Promise<BalanceAdjustmentResult> => {
  const row = await load(ctx, input.adjustmentId);
  await authorizeAbout(ctx, { capability: BALANCES_ADJUST, relationship: { id: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId } });
  ctx.expectVersion(row.version);
  if (row.state !== 'pending') throw refuse('domain_rule_violated', 'adjustment_closed');
  const [updated] = await ctx.tx.update(T).set({ state: 'withdrawn', decidedAt: ctx.clock.now(), version: row.version + 1 }).where(whereId(ctx, row.id)).returning();
  if (row.approvalCaseId) await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'time-off.balance_adjustment.withdrawn' });
  await recordAuditEvent(ctx, {
    action: 'time-off.balance_adjustment.withdrawn',
    subject: subjectOf(row),
    changes: [{ table: T, id: row.id, fields: [{ column: T.state, from: 'pending', to: 'withdrawn' }] }],
  });
  return resultOf(updated!);
});

export interface RestoreExpiredInput {
  readonly relationshipId: Id;
  /** The lot past its expiry that received the returned quantity. */
  readonly lotId: Id;
  /** Positive, at most what the expired lot holds. */
  readonly quantity: string;
  /** The last day the restored quantity may be used; after today. */
  readonly useBy: LocalDate;
  readonly reason: string;
}

/** Makes a returned quantity of an expired lot usable again, in a new lot. */
export const restoreExpired = defineCommand('time-off.restoreExpired', async (ctx, input: RestoreExpiredInput & { id?: Id | null }): Promise<BalanceAdjustmentResult> => {
  const reason = reasonOf(input.reason);
  const quantity = parseQuantity(input.quantity);
  if (!Quantity.isPositive(quantity)) throw refuse('invalid_input', 'quantity_positive', ['quantity']);
  const { relationship, lot, on } = await lotOf(ctx, input);
  await lockLots(ctx, relationship.id);
  if (lot.state !== 'expired' && (lot.expiresOn === null || lot.expiresOn > on)) throw refuse('domain_rule_violated', 'lot_not_expired', ['lotId']);
  const useBy = LocalDate.parse(input.useBy);
  if (useBy <= on) throw refuse('invalid_input', 'use_by_in_future', ['useBy']);
  const { facts } = await lotsWithEntries(ctx, { relationshipId: relationship.id });
  const own = facts.find(item => item.id === lot.id);
  const held = own ? figuresOf(own, on).balance : Quantity.zero;
  if (Quantity.compare(quantity, held) > 0) throw refuse('domain_rule_violated', 'more_than_returned', ['quantity'], { available: held });

  const [row] = await ctx.tx.insert(T).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    relationshipId: relationship.id,
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    lotId: lot.id,
    absenceTypeCode: lot.absenceTypeCode,
    kind: 'restoration',
    state: 'posted',
    quantity,
    effectiveOn: on,
    useBy,
    reason,
    requestedBy: actorName(ctx),
    decidedAt: ctx.clock.now(),
  }).returning();
  if (!row) throw new Error('time-off: the restoration was not written');
  const { lot: restored } = await upsertLot(ctx, {
    relationship,
    absenceTypeCode: lot.absenceTypeCode,
    key: `restore:${row.id}`,
    source: 'manual',
    earnFrom: on,
    earnTo: on,
    availableFrom: on,
    useBy,
    expiresOn: LocalDate.addDays(useBy, 1),
    unit: lot.unit,
    state: 'vested',
    basis: { lines: [{ key: 'huvela.time_off_changes.basis.restored', params: { quantity, from: lot.earnFrom } }] },
  });
  const moved = await appendEntry(ctx, { lot, kind: 'adjustment', quantity: Quantity.negate(quantity), effectiveOn: on, reason, idempotencyKey: `restore:${row.id}:out` });
  const granted = await appendEntry(ctx, { lot: restored, kind: 'grant', quantity, effectiveOn: on, reason, idempotencyKey: `restore:${row.id}:in` });
  await ctx.tx.update(T).set({ restoredLotId: restored.id }).where(whereId(ctx, row.id));
  await recordAuditEvent(ctx, {
    action: 'time-off.balance_adjustment.restored',
    subject: subjectOf(row),
    reason,
    changes: [
      { table: T, id: row.id, fields: [T.lotId, T.quantity, T.useBy, T.state, T.restoredLotId] },
      ...[moved, granted].flatMap(entry => (entry ? [{ table: timeOffLedgerEntry, id: entry.id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity] }] : [])),
    ],
  });
  await changed(ctx, lot, on);
  await changed(ctx, restored, on);
  return resultOf({ ...row, restoredLotId: restored.id });
});

/** One adjustment or restoration as the specialist list shows it. */
export interface BalanceAdjustmentView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string;
  readonly lotId: Id;
  readonly absenceTypeCode: string;
  readonly kind: BalanceAdjustmentRow['kind'];
  readonly state: AdjustmentState;
  /** `null` where the viewer's Grant does not carry `time`. */
  readonly quantity: string | null;
  readonly effectiveOn: LocalDate | null;
  readonly useBy: LocalDate | null;
  readonly reason: string | null;
  readonly restoredLotId: Id | null;
  readonly approvalCaseId: Id | null;
  readonly version: number;
}

/** The adjustments and restorations the viewer may see, newest first, at most 200. */
export const balanceAdjustments = defineQuery('time-off.balanceAdjustments', async (ctx, input: { relationshipId?: Id | null; state?: AdjustmentState | null }): Promise<{ readonly items: readonly BalanceAdjustmentView[] }> => {
  const rows = await readAnchored<BalanceAdjustmentRow>(ctx, {
    lens: 'hr',
    subjectKind: balanceAdjustmentKind,
    table: T,
    query: (where, select) => ctx.tx.select({ ...getTableColumns(T), ...select })
      .from(T)
      .where(and(
        eq(T.organizationId, ctx.organization.id),
        where,
        ...(input.relationshipId ? [eq(T.relationshipId, input.relationshipId)] : []),
        ...(input.state ? [eq(T.state, input.state)] : []),
      ))
      .orderBy(desc(T.createdAt), desc(T.id))
      .limit(200),
  });
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.flatMap(row => (row.personId ? [row.personId] : [])))], purpose: 'everyday' });
  return {
    items: rows.flatMap((row) => {
      if (!row.personId || !row.relationshipId || !row.lotId || !row.kind || !row.state || !row.absenceTypeCode || row.version === undefined) return [];
      return [{
        id: row.id,
        relationshipId: row.relationshipId,
        personId: row.personId,
        personName: names.get(row.personId) ?? '',
        lotId: row.lotId,
        absenceTypeCode: row.absenceTypeCode,
        kind: row.kind,
        state: row.state,
        quantity: row.quantity ?? null,
        effectiveOn: row.effectiveOn ?? null,
        useBy: row.useBy ?? null,
        reason: row.reason ?? null,
        restoredLotId: row.restoredLotId ?? null,
        approvalCaseId: row.approvalCaseId ?? null,
        version: row.version,
      }];
    }),
  };
});
