/**
 * Equipment's contributions to the Journey Action and Holdings registries.
 *
 * - `assets.provide_equipment`: resolves the Kits for the relationship on the Reference Date and
 *   opens one Provision line per line in the Custodian's queue. Done when no line is open and every
 *   Delivery's term is settled. Reversal: open lines are waived; delivered items get return lines
 *   (`needs_human`: someone has to collect them).
 * - `assets.reconcile_kit` (moves): compares what the relationship holds with the Kits of its facts
 *   on the effective date and opens the additions as Provision lines and the items no longer
 *   called for as return lines; carry-overs to a new relationship are listed by `reconcileKit` and
 *   confirmed with `carryOver`. A person confirms every line in the queue.
 * - `assets.collect_returns`: one return line per open, returnable Custody, due on the Reference
 *   Date (the last day). Done when every return is received or referred. Reversal cancels its lines.
 *
 * A reference is `<journeyId>:<itemKey>`; every row the action opens carries it.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { subjectKinds } from '../../../kernel/ids';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { type ReconcileProposal, reconcile } from './domain/kits';
import { noPermission } from './errors';
import { authorizeHolder, relationshipAnchors } from './holders';
import { kitFactsOf, resolveKitFor } from './kits';
import { ASSETS_VIEW, assetsToday } from './kinds';
import { openProvisions, waiveLine } from './provisions';
import { cancelReturnsDue, openReturnsDue } from './returns';
import { assetsChargeReferral, assetsCustody, assetsEquipmentAction, assetsOccurrence, assetsProvision, assetsReturnDue } from './schema';
import { deliveriesOf, termSettled } from './deliveries';
import { itemLabels } from './views';

async function claimAction(ctx: CommandContext, input: { ref: string; action: string; relationshipId: Id; referenceDate: LocalDate }) {
  const anchors = await relationshipAnchors(ctx, input.relationshipId, input.referenceDate);
  const [row] = await ctx.tx.insert(assetsEquipmentAction).values({
    ...input, organizationId: ctx.organization.id, personId: anchors.personId, legalEntityId: anchors.legalEntityId,
  }).onConflictDoNothing({ target: [assetsEquipmentAction.organizationId, assetsEquipmentAction.ref] }).returning();
  if (!row) return false;
  await recordAuditEvent(ctx, {
    action: 'assets.equipment_action.started',
    subject: { kind: subjectKinds.parse('employment_relationship'), id: input.relationshipId, personId: anchors.personId, legalEntityId: anchors.legalEntityId },
    changes: [{ table: assetsEquipmentAction, id: row.id, fields: [assetsEquipmentAction.action, assetsEquipmentAction.referenceDate] }],
  });
  return true;
}

function dateParam(input: { params: Readonly<Record<string, unknown>>; referenceDate?: LocalDate | null }, name: string, fallback: LocalDate): LocalDate {
  const value = input.params[name] ?? input.referenceDate;
  return typeof value === 'string' && LocalDate.is(value) ? value : fallback;
}

async function provisionsOf(ctx: OperationContext, ref: string) {
  return ctx.tx.select().from(assetsProvision)
    .where(and(eq(assetsProvision.organizationId, ctx.organization.id), eq(assetsProvision.journeyRef, ref)));
}

async function linkReturns(ctx: CommandContext, ref: string, rows: readonly { id: Id }[]): Promise<void> {
  if (rows.length === 0) return;
  await ctx.tx.update(assetsEquipmentAction).set({ returnDueIds: rows.map(row => row.id) })
    .where(and(eq(assetsEquipmentAction.organizationId, ctx.organization.id), eq(assetsEquipmentAction.ref, ref)));
}

async function hasPendingReturns(ctx: OperationContext, ids: readonly Id[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const pending = await ctx.tx.select({ custodyId: assetsReturnDue.custodyId }).from(assetsReturnDue)
    .where(and(eq(assetsReturnDue.organizationId, ctx.organization.id), inArray(assetsReturnDue.id, [...ids]), inArray(assetsReturnDue.state, ['open', 'dispatched'])));
  if (pending.length === 0) return false;
  const referrals = await ctx.tx.select({ custodyId: assetsOccurrence.custodyId }).from(assetsOccurrence)
    .innerJoin(assetsChargeReferral, and(eq(assetsChargeReferral.organizationId, assetsOccurrence.organizationId), eq(assetsChargeReferral.occurrenceId, assetsOccurrence.id)))
    .where(and(eq(assetsOccurrence.organizationId, ctx.organization.id), inArray(assetsOccurrence.custodyId, pending.map(row => row.custodyId)), eq(assetsOccurrence.kind, 'not_returned')));
  const referred = new Set(referrals.map(row => row.custodyId));
  return pending.some(row => !referred.has(row.custodyId));
}

/** Whether every line an action opened is closed and every term of its Deliveries is settled. */
async function linesStatus(ctx: OperationContext, ref: string): Promise<'open' | 'done'> {
  const [run] = await ctx.tx.select({ returnDueIds: assetsEquipmentAction.returnDueIds }).from(assetsEquipmentAction)
    .where(and(eq(assetsEquipmentAction.organizationId, ctx.organization.id), eq(assetsEquipmentAction.ref, ref)));
  if (!run) return 'open';
  const provisions = await provisionsOf(ctx, ref);
  if (provisions.some(row => row.state === 'planned' || row.state === 'reserved')) return 'open';
  if (await hasPendingReturns(ctx, run.returnDueIds)) return 'open';
  const deliveries = await deliveriesOf(ctx, provisions.flatMap(row => (row.deliveryId ? [row.deliveryId] : [])));
  for (const delivery of deliveries.values()) if ((await termSettled(ctx, delivery)) === 'pending') return 'open';
  return 'done';
}

type RunInput = Parameters<typeof dateParam>[0] & { journeyId: Id; itemKey: string; relationshipId: Id };
const refOf = (input: RunInput) => `${input.journeyId}:${input.itemKey}`;

const provideEquipmentAction = {
  key: 'assets.provide_equipment',
  owner: 'assets',
  statutory: false as const,
  params: {},
  async start(ctx: CommandContext, input: RunInput) {
    const ref = refOf(input);
    const date = dateParam(input, 'date', assetsToday(ctx));
    if (!await claimAction(ctx, { ref, action: this.key, relationshipId: input.relationshipId, referenceDate: date })) return ref;
    const resolution = await resolveKitFor(ctx, { relationshipId: input.relationshipId, date });
    const lines = resolution.lines.flatMap(line => (line.kind === 'asset_type' ? [{ assetTypeId: line.assetTypeId, quantity: line.quantity, kitIds: line.kitIds }] : []));
    await openProvisions(ctx, { relationshipId: input.relationshipId, origin: 'kit', lines, journeyRef: ref });
    return ref;
  },
  status: linesStatus,
  async reverse(ctx: CommandContext, ref: string, reason: string): Promise<'nothing_to_reverse' | 'reversed' | 'needs_human'> {
    const provisions = await provisionsOf(ctx, ref);
    if (provisions.length === 0) return 'nothing_to_reverse';
    for (const row of provisions) {
      if (row.state === 'planned' || row.state === 'reserved') await waiveLine(ctx, { provisionId: row.id, reason, authorized: true });
    }
    const delivered = provisions.filter(row => row.state === 'delivered' && row.deliveryId !== null);
    if (delivered.length === 0) return 'reversed';
    const custodies = await ctx.tx.select({ id: assetsCustody.id, relationshipId: assetsCustody.relationshipId }).from(assetsCustody)
      .where(and(eq(assetsCustody.organizationId, ctx.organization.id), inArray(assetsCustody.deliveryId, delivered.map(row => row.deliveryId!)), eq(assetsCustody.state, 'open')));
    if (custodies.length === 0) return 'reversed';
    await openReturnsDue(ctx, { relationshipId: delivered[0]!.relationshipId, dueOn: assetsToday(ctx), journeyRef: `${ref}:reversal`, custodyIds: custodies.map(row => row.id) });
    return 'needs_human';
  },
};

const collectReturnsAction = {
  key: 'assets.collect_returns',
  owner: 'assets',
  statutory: false as const,
  params: { lastDay: 'date' } as const,
  async start(ctx: CommandContext, input: RunInput) {
    const ref = refOf(input);
    const date = dateParam(input, 'lastDay', assetsToday(ctx));
    if (!await claimAction(ctx, { ref, action: this.key, relationshipId: input.relationshipId, referenceDate: date })) return ref;
    await linkReturns(ctx, ref, await openReturnsDue(ctx, { relationshipId: input.relationshipId, dueOn: date, journeyRef: ref, includeExisting: true }));
    return ref;
  },
  status: linesStatus,
  async reverse(ctx: CommandContext, ref: string): Promise<'reversed' | 'nothing_to_reverse'> {
    const cancelled = await cancelReturnsDue(ctx, ref);
    return cancelled > 0 ? 'reversed' : 'nothing_to_reverse';
  },
};

/** The proposals of a move: what to keep, return, add or carry over, against the Kits on the date. */
export async function proposeReconciliation(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; toRelationshipId?: Id | null }): Promise<ReconcileProposal[]> {
  const target = input.toRelationshipId ?? input.relationshipId;
  const resolution = await resolveKitFor(ctx, { relationshipId: target, date: input.date, facts: await kitFactsOf(ctx, target, input.date) });
  const held = await ctx.tx.select({ id: assetsCustody.id, assetTypeId: assetsCustody.assetTypeId, quantity: assetsCustody.quantity }).from(assetsCustody)
    .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.relationshipId, input.relationshipId), eq(assetsCustody.state, 'open')));
  return reconcile(held.map(row => ({ custodyId: row.id, assetTypeId: row.assetTypeId, quantity: row.quantity })), resolution.lines, { newRelationship: target !== input.relationshipId });
}

export interface ReconcileLine extends ReconcileProposal {
  readonly assetTypeName: string;
}

/** The proposals of a move for the Custodian's screen. */
export const reconcileKit = defineQuery('assets.reconcileKit', async (ctx, input: { relationshipId: Id; date: LocalDate; toRelationshipId?: Id | null }): Promise<ReconcileLine[]> => {
  if (!ctx.can(ASSETS_VIEW)) throw noPermission(ASSETS_VIEW);
  for (const relationshipId of new Set([input.relationshipId, input.toRelationshipId ?? input.relationshipId])) {
    const anchors = await relationshipAnchors(ctx, relationshipId, input.date);
    await authorizeHolder(ctx, ASSETS_VIEW, { relationshipId, ...anchors });
  }
  return kitDifferenceFor(ctx, input);
});

/** Read-only Journey adapter. The calling area projects the result through its own access rule. */
export async function kitDifferenceFor(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; toRelationshipId?: Id | null }): Promise<ReconcileLine[]> {
  const proposals = await proposeReconciliation(ctx, input);
  const labels = await itemLabels(ctx, { assetTypeIds: proposals.map(item => item.assetTypeId), assetIds: [] });
  return proposals.map(item => ({ ...item, assetTypeName: labels.types.get(item.assetTypeId)?.name ?? '' }));
}

const reconcileKitAction = {
  key: 'assets.reconcile_kit',
  owner: 'assets',
  statutory: false as const,
  params: { effectiveDate: 'date' } as const,
  async start(ctx: CommandContext, input: RunInput) {
    const ref = refOf(input);
    const date = dateParam(input, 'effectiveDate', assetsToday(ctx));
    if (!await claimAction(ctx, { ref, action: this.key, relationshipId: input.relationshipId, referenceDate: date })) return ref;
    const proposals = await proposeReconciliation(ctx, { relationshipId: input.relationshipId, date });
    const adds = proposals.filter(item => item.action === 'add');
    if (adds.length > 0) {
      await openProvisions(ctx, { relationshipId: input.relationshipId, origin: 'kit', lines: adds.map(item => ({ assetTypeId: item.assetTypeId, quantity: item.quantity })), journeyRef: ref });
    }
    const returns = proposals.filter(item => item.action === 'return' && item.custodyId !== null);
    if (returns.length > 0) {
      await linkReturns(ctx, ref, await openReturnsDue(ctx, { relationshipId: input.relationshipId, dueOn: date, journeyRef: ref, custodyIds: returns.map(item => item.custodyId!), includeExisting: true }));
    }
    return ref;
  },
  status: linesStatus,
  async reverse(ctx: CommandContext, ref: string, reason: string): Promise<'reversed' | 'nothing_to_reverse'> {
    const provisions = await provisionsOf(ctx, ref);
    for (const row of provisions) {
      if (row.state === 'planned' || row.state === 'reserved') await waiveLine(ctx, { provisionId: row.id, reason, authorized: true });
    }
    const cancelled = await cancelReturnsDue(ctx, ref);
    return provisions.length + cancelled > 0 ? 'reversed' : 'nothing_to_reverse';
  },
};

export const equipmentJourneyActions = [provideEquipmentAction, reconcileKitAction, collectReturnsAction] as const;

export function equipmentHoldingLabel(row: { assetTypeId: Id; assetId: Id | null; quantity: number }, labels: Awaited<ReturnType<typeof itemLabels>>, includeQuantity = true): string {
  const tag = row.assetId ? labels.assets.get(row.assetId)?.tag : null;
  return [labels.types.get(row.assetTypeId)?.name ?? '', tag ?? (includeQuantity && row.quantity > 1 ? `× ${row.quantity}` : '')].filter(Boolean).join(' ');
}

/** What a relationship holds as equipment: every open Custody, with the return proposed for returnable items. */
export const equipmentHoldingsSource = {
  kind: 'assets.custody',
  owner: 'assets',
  dataClass: 'employment' as const,
  async find(ctx: OperationContext, input: { relationshipId: Id }) {
    const rows = await ctx.tx.select().from(assetsCustody)
      .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.relationshipId, input.relationshipId), eq(assetsCustody.state, 'open')));
    if (rows.length === 0) return [];
    const labels = await itemLabels(ctx, { assetTypeIds: rows.map(row => row.assetTypeId), assetIds: rows.flatMap(row => (row.assetId ? [row.assetId] : [])) });
    return rows.map((row) => {
      const type = labels.types.get(row.assetTypeId);
      return {
        kind: 'assets.custody',
        label: equipmentHoldingLabel(row, labels),
        ref: row.id,
        command: 'assets.recordReturn',
        proposedAction: type?.returnable === false ? 'end' as const : 'return' as const,
        due: row.expectedReturn,
      };
    });
  },
};
