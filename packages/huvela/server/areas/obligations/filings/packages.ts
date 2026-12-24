/**
 * Filing packages and dispatches. A revision leaves Huvela only inside an approved package:
 * per-worker Fact Notices are batched per Legal Entity and approved by a holder of
 * `huvela.filings.approve` (a command with a reason, no Approval Case). A Dispatch records how the
 * package left (`handoff` to the processor, `export` of the notices; `transmission` is refused in
 * the first release: Huvela transmits nothing) and moves each requirement's dispatch axis.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { basePay } from '../../pay';
import { getDocument } from '../../../kernel/documents';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { notFound, refuse } from '../register/errors';
import { FILINGS_APPROVE, OBLIGATIONS_MANAGE, actorId, filingPackageKind, obligationsToday, requirePermission } from '../register/kinds';
import { obligationsObligation } from '../register/schema';
import type { DispatchChannel } from './domain/filing';
import { filingPeriods } from './impacts';
import { requirementForWrite } from './requirements';
import { obligationsFilingDispatch, obligationsFilingPackage, obligationsFilingRequirement, obligationsFilingRevision } from './schema';

/**
 * Approves the latest revision of each requirement as one package. Every requirement must be
 * `ready`, of one Legal Entity, not ended by a mark; each is checked through the access module.
 */
export const approveFilingPackage = defineCommand('obligations.approveFilingPackage', async (ctx, input: { requirementIds: readonly Id[]; note?: string | null }) => {
  requirePermission(ctx, FILINGS_APPROVE);
  const ids = [...new Set(input.requirementIds)];
  const rows = await ctx.tx.select({ requirement: obligationsFilingRequirement, obligation: obligationsObligation })
    .from(obligationsFilingRequirement)
    .innerJoin(obligationsObligation, and(eq(obligationsObligation.organizationId, obligationsFilingRequirement.organizationId), eq(obligationsObligation.id, obligationsFilingRequirement.obligationId)))
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), inArray(obligationsFilingRequirement.id, ids)));
  if (rows.length !== ids.length) throw notFound('filing_requirement');
  const entities = new Set(rows.map(row => row.obligation.legalEntityId));
  if (entities.size !== 1) throw refuse('domain_rule_violated', 'package_one_legal_entity', ['requirementIds']);
  const revisionIds: Id[] = [];
  for (const { requirement, obligation } of rows) {
    if (obligation.personId) {
      await authorize(ctx, { capability: FILINGS_APPROVE, subject: { personId: obligation.personId, relationshipId: obligation.relationshipId, legalEntityId: obligation.legalEntityId }, classes: ['employment', 'personal_identity'] });
    }
    if (requirement.mark !== null) throw refuse('domain_rule_violated', 'requirement_closed', ['requirementIds'], { eventType: requirement.eventType });
    // A Fact Notice can be handed off explicitly with missing facts or unknown external history.
    if (requirement.preparation !== 'ready' && !(requirement.preparation === 'blocked' && (requirement.blockedReason === 'external_history_unknown' || requirement.blockedReason === 'missing_facts'))) {
      throw refuse('domain_rule_violated', 'requirement_not_ready', ['requirementIds'], { eventType: requirement.eventType });
    }
    const [latest] = await ctx.tx.select({ id: obligationsFilingRevision.id }).from(obligationsFilingRevision)
      .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, requirement.id)))
      .orderBy(desc(obligationsFilingRevision.number))
      .limit(1);
    if (!latest) throw notFound('filing_revision');
    revisionIds.push(latest.id);
  }
  const [created] = await ctx.tx.insert(obligationsFilingPackage).values({
    organizationId: ctx.organization.id,
    legalEntityId: [...entities][0]!,
    revisionIds,
    approvedBy: actorId(ctx),
    approvedAt: ctx.clock.now(),
    note: input.note?.trim() || null,
  }).returning();
  await ctx.tx.update(obligationsFilingRequirement)
    .set({ preparation: 'approved', updatedAt: ctx.clock.now() })
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), inArray(obligationsFilingRequirement.id, ids)));
  await recordAuditEvent(ctx, {
    action: 'obligations.filing_package.approved',
    subject: { kind: filingPackageKind, id: created!.id, legalEntityId: created!.legalEntityId },
    ...(input.note?.trim() ? { reason: input.note.trim() } : {}),
    changes: [
      { table: obligationsFilingPackage, id: created!.id, fields: [obligationsFilingPackage.revisionIds] },
      ...ids.map(id => ({ table: obligationsFilingRequirement, id, fields: [obligationsFilingRequirement.preparation] })),
    ],
  });
  return { id: created!.id, revisionIds };
});

export interface RecordDispatchInput {
  readonly packageId: Id;
  readonly channel: DispatchChannel;
  readonly recipient?: string | null;
  readonly dispatchedOn: LocalDate;
  readonly documentId?: Id | null;
  readonly note?: string | null;
  readonly onBehalfOf?: string | null;
}

/**
 * Records that an approved package left Huvela: handed to the processor or exported. Each
 * requirement's dispatch axis becomes `dispatched` and its Obligation `delivered` with the level
 * `claimed` (a hand-off is not a filing: acceptance needs the authority's receipt).
 */
export const recordDispatch = defineCommand('obligations.recordDispatch', async (ctx, input: RecordDispatchInput) => {
  requirePermission(ctx, OBLIGATIONS_MANAGE);
  if (input.channel === 'transmission') throw refuse('domain_rule_violated', 'transmission_unsupported', ['channel']);
  const dispatchedOn = LocalDate.parse(input.dispatchedOn);
  if (LocalDate.compare(dispatchedOn, obligationsToday(ctx)) > 0) throw refuse('invalid_input', 'delivered_in_future', ['dispatchedOn']);
  const [found] = await ctx.tx.select().from(obligationsFilingPackage)
    .where(and(eq(obligationsFilingPackage.organizationId, ctx.organization.id), eq(obligationsFilingPackage.id, input.packageId)))
    .limit(1);
  if (!found) throw notFound('filing_package');
  if (input.documentId) await getDocument(ctx, { id: input.documentId });
  const [dispatch] = await ctx.tx.insert(obligationsFilingDispatch).values({
    organizationId: ctx.organization.id,
    packageId: found.id,
    channel: input.channel,
    recipient: input.recipient?.trim() || null,
    dispatchedOn,
    documentId: input.documentId ?? null,
    note: input.note?.trim() || null,
    recordedBy: actorId(ctx),
    onBehalfOf: input.onBehalfOf?.trim() || null,
    recordedAt: ctx.clock.now(),
  }).returning();
  const revisions = await ctx.tx.select().from(obligationsFilingRevision)
    .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), inArray(obligationsFilingRevision.id, [...found.revisionIds] as Id[])));
  const requirementIds = revisions.map(row => row.requirementId);
  for (const revision of revisions) {
    const { requirement, obligation } = await requirementForWrite(ctx, revision.requirementId);
    const [latest] = await ctx.tx.select({ id: obligationsFilingRevision.id }).from(obligationsFilingRevision)
      .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, requirement.id)))
      .orderBy(desc(obligationsFilingRevision.number)).limit(1);
    if (latest?.id !== revision.id || requirement.preparation !== 'approved' || requirement.mark) throw refuse('domain_rule_violated', 'package_superseded');
    if (requirement.dispatch === 'dispatched') throw refuse('domain_rule_violated', 'already_dispatched');
    const pay = obligation.relationshipId && revision.pins.readings['pay.base_pay']
      ? await basePay(ctx, { relationshipId: obligation.relationshipId, date: requirement.factDate })
      : null;
    if (pay && (pay.state !== 'known' || pay.id !== revision.pins.readings['pay.base_pay'])) throw refuse('domain_rule_violated', 'revision_facts_changed');
    await filingPeriods.lock(ctx, { kind: 'filing', from: requirement.factDate, to: LocalDate.addDays(requirement.factDate, 1), artifact: { kind: 'filing_revision', id: revision.id }, uses: pay ? [pay] : [] });
  }
  if (requirementIds.length > 0) {
    await ctx.tx.update(obligationsFilingRequirement)
      .set({ dispatch: 'dispatched', authority: 'processing', updatedAt: ctx.clock.now() })
      .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), inArray(obligationsFilingRequirement.id, requirementIds)));
    const requirements = await ctx.tx.select({ obligationId: obligationsFilingRequirement.obligationId }).from(obligationsFilingRequirement)
      .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), inArray(obligationsFilingRequirement.id, requirementIds)));
    const obligations = await ctx.tx.select().from(obligationsObligation)
      .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), inArray(obligationsObligation.id, requirements.map(row => row.obligationId))));
    for (const row of obligations) {
      if (row.state !== 'open' && row.state !== 'returned') continue;
      const late = Math.max(0, LocalDate.daysBetween(row.dueOn, dispatchedOn));
      await ctx.tx.update(obligationsObligation)
        .set({ state: 'delivered', deliveredOn: dispatchedOn, deliveredLate: late > 0, daysLate: late, version: row.version + 1, updatedAt: ctx.clock.now() })
        .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), eq(obligationsObligation.id, row.id)));
    }
  }
  await recordAuditEvent(ctx, {
    action: 'obligations.filing_package.dispatched',
    subject: { kind: filingPackageKind, id: found.id, legalEntityId: found.legalEntityId },
    changes: [{ table: obligationsFilingDispatch, id: dispatch!.id, fields: [obligationsFilingDispatch.channel, obligationsFilingDispatch.dispatchedOn, obligationsFilingDispatch.recipient] }],
  });
  return { id: dispatch!.id, packageId: found.id, requirementIds };
});
