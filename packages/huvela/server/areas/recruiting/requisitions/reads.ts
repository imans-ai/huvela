/**
 * The reads of requisitions:
 *
 * - `requisitions(ctx, filter)`: the specialists' list, filtered to the actor's Grants for
 *   `huvela.recruiting.view` (`scopesOf`); a requisition is not about a Person.
 * - `myRequisitions(ctx)`: the lens of a manager: what they asked for, what they lead and what
 *   waits for their decision.
 * - `requisition(ctx, { id })`: one requisition with its revisions, Slots, range snapshot and the
 *   actions the actor may take, for anyone who reaches it one of those ways. The relationship a
 *   replacement Slot replaces is shown only to a viewer the access module lets read it; others see
 *   "replacement" alone.
 * - `requisitionChoices(ctx)`: what the requisition form offers the actor: the units they may ask
 *   for, the Legal Entities and Establishments, the Jobs and Cost Centres, and the approval setting.
 */
import { type SQL, and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { pendingApprovals } from '../../../kernel/approvals';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { RelationshipKind } from '../../../kernel/people-port';
import { listEstablishments, listLegalEntities } from '../../../kernel/structure';
import type { Instant, LocalDate } from '../../../kernel/time';
import { orgChoices } from '../../org';
import type { RequisitionApproval } from '../configuration/domain/model';
import { actorId, groupErrors } from '../configuration/errors';
import { PARTICIPATE, RECRUITING_VIEW, REQUISITIONS_MANAGE, REQUISITIONS_REQUEST, recruitingToday } from '../configuration/kinds';
import { settingsOf } from '../configuration/settings';
import { type PlanCapacityStatus, type RecruitingQuotaHint, planCapacityFor, quotaStatusFor } from './ports';
import { type SlotCounts, isFilled, slotCounts } from './domain/slots';
import type { MaterialChange, PayPeriod, RequisitionKind } from './domain/terms';
import { REQUISITION_REQUEST_TYPE, slotKind } from './kinds';
import { type Labelled, type Labels, labelsFor } from './labels';
import { type RequisitionRow, type SlotRow, findRequisition, slotsOf } from './requisitions';
import { type AuthorisationMeans, type RequisitionState, recruitingRequisition, recruitingRequisitionRevision, recruitingRequisitionSlot } from './schema';
import { covers, grantScopes, managedUnits } from './scope';

const { notFound, noPermission } = groupErrors('requisitions');

export interface BudgetView {
  readonly min: string | null;
  readonly max: string | null;
  readonly currency: string;
  readonly payPeriod: PayPeriod;
}

export interface RequisitionSummary {
  readonly id: Id;
  readonly number: string;
  readonly title: string;
  readonly state: RequisitionState;
  readonly frozen: boolean;
  readonly kind: RequisitionKind;
  readonly standing: boolean;
  readonly validUntil: LocalDate | null;
  readonly legalEntity: Labelled;
  readonly establishment: Labelled | null;
  readonly unit: Labelled;
  readonly job: Labelled;
  readonly slots: SlotCounts & { readonly filled: boolean };
  readonly requester: Labelled | null;
  readonly hiringManager: Labelled | null;
  /** An amendment of the authorised requisition waits for approval. */
  readonly amendmentPending: boolean;
  readonly createdAt: Instant;
  readonly version: number;
}

export interface RevisionView {
  readonly revision: number;
  readonly slots: number;
  readonly budget: BudgetView | null;
  readonly validUntil: LocalDate | null;
  readonly materialChanges: readonly MaterialChange[];
  readonly reason: string | null;
  readonly range: BudgetView & { readonly reference: string; readonly version: string } | null;
  readonly submittedAt: Instant;
}

export interface SlotLineView {
  readonly id: Id;
  readonly ordinal: number;
  readonly state: SlotRow['state'];
  readonly fte: string;
  /** `null`: not a replacement; `hidden`: a replacement whose relationship the viewer may not read. */
  readonly replaces: { readonly relationshipId: Id; readonly person: Labelled } | 'hidden' | null;
}

export type RequisitionAction = 'edit' | 'submit' | 'amend' | 'authorise' | 'cancel' | 'freeze' | 'unfreeze';

export interface RequisitionDetail extends RequisitionSummary {
  readonly planCapacity: PlanCapacityStatus | null;
  readonly quotaHint: RecruitingQuotaHint | null;
  readonly justification: string | null;
  readonly relationshipKind: RelationshipKind;
  readonly costCentre: Labelled | null;
  readonly budget: BudgetView | null;
  readonly frozenReason: string | null;
  readonly cancelledReason: string | null;
  readonly authorisation: { readonly means: AuthorisationMeans; readonly at: Instant | null; readonly revision: number | null } | null;
  readonly approvalCaseId: Id | null;
  readonly approvalRequired: boolean;
  readonly revisions: readonly RevisionView[];
  /** The amendment waiting for approval, with what is material in it. */
  readonly pendingAmendment: RevisionView | null;
  readonly slotLines: readonly SlotLineView[];
  readonly actions: readonly RequisitionAction[];
}

const budgetOf = (row: { budgetMin: string | null; budgetMax: string | null; currency: string | null; payPeriod: PayPeriod | null }): BudgetView | null =>
  (row.currency === null || row.payPeriod === null ? null : { min: row.budgetMin, max: row.budgetMax, currency: row.currency, payPeriod: row.payPeriod });

function summaryOf(row: RequisitionRow, slots: readonly SlotRow[], labels: Labels): RequisitionSummary {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    state: row.state,
    frozen: row.frozen,
    kind: row.kind,
    standing: row.standing,
    validUntil: row.validUntil,
    legalEntity: labels.legalEntity(row.legalEntityId),
    establishment: labels.establishment(row.establishmentId),
    unit: labels.unit(row.unitId)!,
    job: labels.job(row.jobId)!,
    slots: { ...slotCounts(slots), filled: isFilled(slots) },
    requester: labels.person(row.requesterPersonId),
    hiringManager: labels.person(row.hiringManagerPersonId),
    amendmentPending: row.pendingRevision !== null,
    createdAt: row.createdAt,
    version: row.version,
  };
}

/** The summaries of rows, with their Slots and names in one read each. */
async function summaries(ctx: OperationContext, rows: readonly RequisitionRow[]): Promise<RequisitionSummary[]> {
  const slots = await slotsOf(ctx, rows.map(row => row.id));
  const labels = await labelsFor(ctx, {
    on: recruitingToday(ctx),
    unitIds: rows.map(row => row.unitId),
    jobIds: rows.map(row => row.jobId),
    personIds: rows.flatMap(row => [row.requesterPersonId, row.hiringManagerPersonId]),
  });
  return rows.map(row => summaryOf(row, slots.filter(slot => slot.requisitionId === row.id), labels));
}

/** The requisitions waiting for the actor's decision in the Inbox. */
async function awaitingMyDecision(ctx: OperationContext): Promise<Id[]> {
  return (await pendingApprovals(ctx, {})).filter(item => item.requestType === REQUISITION_REQUEST_TYPE).map(item => item.subject.id);
}

/** The requisitions the actor reaches as requester, hiring manager or approver. */
async function lensWhere(ctx: OperationContext): Promise<SQL | null> {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(PARTICIPATE)) return null;
  const personId = await linkedPersonOf(ctx);
  const parts: SQL[] = [eq(recruitingRequisition.requestedBy, actorId(ctx))];
  if (personId !== null) parts.push(eq(recruitingRequisition.requesterPersonId, personId), eq(recruitingRequisition.hiringManagerPersonId, personId));
  const awaiting = await awaitingMyDecision(ctx);
  if (awaiting.length > 0) parts.push(inArray(recruitingRequisition.id, awaiting));
  return or(...parts)!;
}

/** The requisitions inside the actor's Grants for reading or managing them. */
async function grantWhere(ctx: OperationContext): Promise<SQL | null> {
  const parts: SQL[] = [];
  for (const capability of [RECRUITING_VIEW, REQUISITIONS_MANAGE]) {
    const scopes = await grantScopes(ctx, capability);
    if (scopes && scopes.scopes.length > 0) parts.push(scopes.where({ legalEntity: recruitingRequisition.legalEntityId, unit: recruitingRequisition.unitId }));
  }
  return parts.length > 0 ? or(...parts)! : null;
}

export interface RequisitionFilter {
  readonly state?: RequisitionState | null;
  readonly search?: string | null;
}

/** The specialists' list: every requisition inside the actor's Grants, newest first. */
export const requisitions = defineQuery('recruiting.requisitions', async (ctx, input: RequisitionFilter): Promise<RequisitionSummary[]> => {
  if (!ctx.can(RECRUITING_VIEW)) throw noPermission(RECRUITING_VIEW);
  const scope = await grantWhere(ctx);
  if (scope === null) return [];
  const search = input.search?.trim();
  const rows = await ctx.tx.select().from(recruitingRequisition).where(and(
    eq(recruitingRequisition.organizationId, ctx.organization.id),
    scope,
    input.state ? eq(recruitingRequisition.state, input.state) : undefined,
    search ? or(ilike(recruitingRequisition.title, `%${search}%`), ilike(recruitingRequisition.number, `%${search}%`)) : undefined,
  )).orderBy(desc(recruitingRequisition.createdAt)).limit(500);
  return summaries(ctx, rows);
});

export interface MyRequisitionsView {
  /** Whether the actor heads a unit or manages people today, so may ask for a hire. */
  readonly mayRequest: boolean;
  readonly requested: readonly RequisitionSummary[];
  readonly awaitingMyDecision: readonly RequisitionSummary[];
}

/** The manager's lens: what they asked for or lead, and what waits for their decision. */
export const myRequisitions = defineQuery('recruiting.myRequisitions', async (ctx, _input: Record<string, never>): Promise<MyRequisitionsView> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(PARTICIPATE)) throw noPermission(REQUISITIONS_REQUEST);
  const personId = await linkedPersonOf(ctx);
  const mine: SQL[] = [eq(recruitingRequisition.requestedBy, actorId(ctx))];
  if (personId !== null) mine.push(eq(recruitingRequisition.requesterPersonId, personId), eq(recruitingRequisition.hiringManagerPersonId, personId));
  const requested = await ctx.tx.select().from(recruitingRequisition)
    .where(and(eq(recruitingRequisition.organizationId, ctx.organization.id), or(...mine)))
    .orderBy(desc(recruitingRequisition.createdAt)).limit(200);
  const awaitingIds = await awaitingMyDecision(ctx);
  const awaiting = awaitingIds.length === 0
    ? []
    : await ctx.tx.select().from(recruitingRequisition)
        .where(and(eq(recruitingRequisition.organizationId, ctx.organization.id), inArray(recruitingRequisition.id, awaitingIds)))
        .orderBy(asc(recruitingRequisition.createdAt));
  return {
    mayRequest: ctx.can(REQUISITIONS_REQUEST) && (await managedUnits(ctx)).size > 0,
    requested: await summaries(ctx, requested),
    awaitingMyDecision: await summaries(ctx, awaiting),
  };
});

/** The replaced relationships of a requisition's Slots that the actor may read. */
async function readableReplacements(ctx: OperationContext, row: RequisitionRow): Promise<ReadonlySet<Id>> {
  const capability = ctx.can(RECRUITING_VIEW) ? RECRUITING_VIEW : ctx.can(REQUISITIONS_REQUEST) ? REQUISITIONS_REQUEST : null;
  if (capability === null) return new Set();
  const rows = await readWithAccess(ctx, {
    capability,
    subjectKind: slotKind,
    subject: { person: recruitingRequisitionSlot.replacesPersonId, relationship: recruitingRequisitionSlot.replacesRelationshipId, legalEntity: recruitingRequisitionSlot.replacesLegalEntityId },
    tables: recruitingRequisitionSlot,
    query: async ({ where, select }) => ctx.tx.select({ id: recruitingRequisitionSlot.id, replacesRelationshipId: recruitingRequisitionSlot.replacesRelationshipId, ...select })
      .from(recruitingRequisitionSlot)
      .where(and(
        eq(recruitingRequisitionSlot.organizationId, ctx.organization.id),
        eq(recruitingRequisitionSlot.requisitionId, row.id),
        sql`${recruitingRequisitionSlot.replacesRelationshipId} is not null`,
        where,
      )),
  });
  return new Set(rows.filter(item => item.replacesRelationshipId).map(item => item.id));
}

function actionsOf(row: RequisitionRow, specialist: boolean, requester: boolean, approval: RequisitionApproval): RequisitionAction[] {
  const open = row.state === 'draft' || row.state === 'returned';
  const actions: RequisitionAction[] = [];
  if (open && (specialist || requester)) actions.push('edit', 'submit');
  if ((row.state === 'pending_approval' || row.state === 'authorised') && (specialist || requester)) actions.push('amend');
  const waiting = open || (row.state === 'pending_approval') || (row.state === 'authorised' && row.pendingRevision !== null);
  if (specialist && approval === 'not_required' && waiting) actions.push('authorise');
  if ((specialist && row.state !== 'cancelled' && row.state !== 'rejected') || (requester && (open || row.state === 'pending_approval'))) actions.push('cancel');
  if (specialist && row.state === 'authorised' && !row.frozen) actions.push('freeze');
  if (specialist && row.frozen) actions.push('unfreeze');
  return actions;
}

const revisionOf = (row: typeof recruitingRequisitionRevision.$inferSelect): RevisionView => ({
  revision: row.revision,
  slots: row.slots,
  budget: budgetOf(row),
  validUntil: row.validUntil,
  materialChanges: row.materialChanges,
  reason: row.amendmentReason,
  range: row.rangeReference !== null && row.rangeVersion !== null && row.rangeMin !== null && row.rangeMax !== null && row.rangeCurrency !== null && row.rangePayPeriod !== null
    ? { reference: row.rangeReference, version: row.rangeVersion, min: row.rangeMin, max: row.rangeMax, currency: row.rangeCurrency, payPeriod: row.rangePayPeriod }
    : null,
  submittedAt: row.createdAt,
});

/** One requisition, for anyone who reaches it through a Grant or as requester, hiring manager or approver. */
export const requisition = defineQuery('recruiting.requisition', async (ctx, input: { id: Id }): Promise<RequisitionDetail> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(PARTICIPATE) && !ctx.can(RECRUITING_VIEW)) throw noPermission(REQUISITIONS_REQUEST);
  const reach = [await grantWhere(ctx), await lensWhere(ctx)].filter((item): item is SQL => item !== null);
  if (reach.length === 0) throw notFound('requisition');
  const [visible] = await ctx.tx.select({ id: recruitingRequisition.id }).from(recruitingRequisition)
    .where(and(eq(recruitingRequisition.organizationId, ctx.organization.id), eq(recruitingRequisition.id, input.id), or(...reach)));
  if (!visible) throw notFound('requisition');
  const row = await findRequisition(ctx, input.id);
  const slots = await slotsOf(ctx, [row.id]);
  const revisions = await ctx.tx.select().from(recruitingRequisitionRevision)
    .where(and(eq(recruitingRequisitionRevision.organizationId, ctx.organization.id), eq(recruitingRequisitionRevision.requisitionId, row.id)))
    .orderBy(desc(recruitingRequisitionRevision.revision));
  const readable = await readableReplacements(ctx, row);
  const labels = await labelsFor(ctx, {
    on: recruitingToday(ctx),
    unitIds: [row.unitId],
    jobIds: [row.jobId],
    costCentreIds: [row.costCentreId],
    personIds: [row.requesterPersonId, row.hiringManagerPersonId, ...slots.filter(slot => readable.has(slot.id)).map(slot => slot.replacesPersonId)],
  });
  const specialist = covers(await grantScopes(ctx, REQUISITIONS_MANAGE), row);
  const personId = await linkedPersonOf(ctx);
  const requester = ctx.can(REQUISITIONS_REQUEST) && ((personId !== null && row.requesterPersonId === personId) || row.requestedBy === actorId(ctx));
  const { requisitionApproval: approval, planEnforcement } = await settingsOf(ctx);
  const pending = row.pendingRevision === null ? null : revisions.find(item => item.revision === row.pendingRevision) ?? null;
  return {
    ...summaryOf(row, slots, labels),
    planCapacity: planEnforcement === 'off' ? null : await planCapacityFor(ctx, { legalEntityId: row.legalEntityId, unitId: row.unitId, jobId: row.jobId, costCentreId: row.costCentreId, requisitionId: row.id, fte: String(row.slots), on: recruitingToday(ctx) }),
    quotaHint: specialist ? await quotaStatusFor(ctx, { legalEntityId: row.legalEntityId, date: recruitingToday(ctx) }) : null,
    justification: row.justification,
    relationshipKind: row.relationshipKind,
    costCentre: labels.costCentre(row.costCentreId),
    budget: budgetOf(row),
    frozenReason: row.frozenReason,
    cancelledReason: row.cancelledReason,
    authorisation: row.authorisationMeans === null ? null : { means: row.authorisationMeans, at: row.authorisedAt, revision: row.authorisedRevision },
    approvalCaseId: row.approvalCaseId,
    approvalRequired: approval === 'required',
    revisions: revisions.map(revisionOf),
    pendingAmendment: pending ? revisionOf(pending) : null,
    slotLines: slots.map(slot => ({
      id: slot.id,
      ordinal: slot.ordinal,
      state: slot.state,
      fte: slot.fte,
      replaces: slot.replacesRelationshipId === null
        ? null
        : readable.has(slot.id) && slot.replacesPersonId !== null
          ? { relationshipId: slot.replacesRelationshipId, person: labels.person(slot.replacesPersonId)! }
          : 'hidden',
    })),
    actions: actionsOf(row, specialist, requester, approval),
  };
});

export interface RequisitionChoices {
  readonly on: LocalDate;
  readonly approvalRequired: boolean;
  readonly legalEntities: readonly { readonly id: Id; readonly name: string; readonly currency: string }[];
  readonly establishments: readonly { readonly id: Id; readonly legalEntityId: Id; readonly name: string }[];
  /** The units the actor may ask for: inside their Grants, or headed or managed by them. */
  readonly units: readonly { readonly id: Id; readonly name: string; readonly depth: number; readonly legalEntityId: Id | null }[];
  readonly jobs: readonly { readonly id: Id; readonly title: string; readonly legalEntityId: Id | null }[];
  readonly costCentres: readonly { readonly id: Id; readonly code: string; readonly name: string; readonly legalEntityId: Id | null }[];
}

/** What the requisition form offers the actor. */
export const requisitionChoices = defineQuery('recruiting.requisitionChoices', async (ctx, _input: Record<string, never>): Promise<RequisitionChoices> => {
  if (!ctx.can(REQUISITIONS_REQUEST) && !ctx.can(REQUISITIONS_MANAGE)) throw noPermission(REQUISITIONS_REQUEST);
  const on = recruitingToday(ctx);
  const choices = await orgChoices(ctx, { on });
  const scopes = await grantScopes(ctx, REQUISITIONS_MANAGE);
  const managed = ctx.can(REQUISITIONS_REQUEST) ? await managedUnits(ctx) : new Set<Id>();
  const inGrants = (legalEntityId: Id) => scopes?.scopes.some(scope => scope.legalEntityIds === null || scope.legalEntityIds.includes(legalEntityId)) ?? false;
  const entities = (await listLegalEntities(ctx, {})).filter(entity => managed.size > 0 || inGrants(entity.id));
  const entityIds = new Set(entities.map(entity => entity.id));
  const units = choices.units.filter(unit => managed.has(unit.id)
    || (scopes?.scopes.some(scope => (scope.unitIds === null || scope.unitIds.includes(unit.id))
      && (unit.legalEntityId === null || scope.legalEntityIds === null || scope.legalEntityIds.includes(unit.legalEntityId))) ?? false));
  return {
    on,
    approvalRequired: (await settingsOf(ctx)).requisitionApproval === 'required',
    legalEntities: entities.map(entity => ({ id: entity.id, name: entity.displayName, currency: entity.currency })),
    establishments: (await listEstablishments(ctx, {}))
      .filter(item => item.active && entityIds.has(item.legalEntityId))
      .map(item => ({ id: item.id, legalEntityId: item.legalEntityId, name: item.attributes?.name ?? item.registrationFormatted })),
    units: units.map(unit => ({ id: unit.id, name: unit.name, depth: unit.depth, legalEntityId: unit.legalEntityId })),
    jobs: choices.jobs.map(job => ({ id: job.id, title: job.title, legalEntityId: job.legalEntityId })),
    costCentres: choices.costCentres,
  };
});
