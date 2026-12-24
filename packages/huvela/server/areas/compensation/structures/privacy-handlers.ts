/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, for one Legal Entity's record): the
 * Pay Placement rows and the Off-cycle Pay Changes. The planning content of a change that was never
 * applied leaves only through the privacy officer's review of the export (ADR 0061).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { ErasureScope } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { compensationOffCycleChange, compensationPayPlacement, compensationPlacementSubject } from './schema';

async function relationshipIds(ctx: OperationContext, personId: Id, legalEntityId?: Id): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: compensationPlacementSubject.relationshipId }).from(compensationPlacementSubject)
    .where(and(
      eq(compensationPlacementSubject.organizationId, ctx.organization.id),
      eq(compensationPlacementSubject.personId, personId),
      ...(legalEntityId ? [eq(compensationPlacementSubject.legalEntityId, legalEntityId)] : []),
    ));
  return rows.map(row => row.id);
}

/** Every Pay Placement row of the Person's relationships, superseded ones included. */
export async function exportPlacements(ctx: OperationContext, personId: Id) {
  const ids = await relationshipIds(ctx, personId);
  if (ids.length === 0) return [];
  return ctx.tx.select({
    relationshipId: compensationPayPlacement.subjectId,
    validFrom: compensationPayPlacement.validFrom,
    validTo: compensationPayPlacement.validTo,
    stepCode: compensationPayPlacement.stepCode,
    gradeOverrideId: compensationPayPlacement.gradeOverrideId,
    overrideReason: compensationPayPlacement.overrideReason,
    kind: compensationPayPlacement.kind,
    recordedAt: compensationPayPlacement.recordedAt,
    supersededAt: compensationPayPlacement.supersededAt,
    movementId: compensationPayPlacement.movementId,
    importRunId: compensationPayPlacement.importRunId,
  })
    .from(compensationPayPlacement)
    .where(and(eq(compensationPayPlacement.organizationId, ctx.organization.id), inArray(compensationPayPlacement.subjectId, ids)))
    .orderBy(asc(compensationPayPlacement.subjectId), asc(compensationPayPlacement.recordedAt));
}

/** Deletes the Pay Placement of the Person's relationships with one Legal Entity, and their subject rows. */
export async function erasePlacements(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  const ids = await relationshipIds(ctx, personId, scope.legalEntityId);
  if (ids.length === 0) return;
  const of = ctx.organization.id;
  await ctx.tx.delete(compensationPayPlacement).where(and(eq(compensationPayPlacement.organizationId, of), inArray(compensationPayPlacement.subjectId, ids)));
  await ctx.tx.delete(compensationPlacementSubject).where(and(eq(compensationPlacementSubject.organizationId, of), inArray(compensationPlacementSubject.relationshipId, ids)));
}

/** The Person's Off-cycle Pay Changes. */
export async function exportOffCycleChanges(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    relationshipId: compensationOffCycleChange.relationshipId,
    effectiveDate: compensationOffCycleChange.effectiveDate,
    reasonCode: compensationOffCycleChange.reasonCode,
    proposal: compensationOffCycleChange.proposal,
    justification: compensationOffCycleChange.justification,
    state: compensationOffCycleChange.state,
    movementId: compensationOffCycleChange.movementId,
    submittedAt: compensationOffCycleChange.submittedAt,
    decidedAt: compensationOffCycleChange.decidedAt,
  })
    .from(compensationOffCycleChange)
    .where(and(eq(compensationOffCycleChange.organizationId, ctx.organization.id), eq(compensationOffCycleChange.personId, personId)))
    .orderBy(asc(compensationOffCycleChange.createdAt));
}

/** Deletes the Person's Off-cycle Pay Changes with one Legal Entity. */
export async function eraseOffCycleChanges(ctx: OperationContext, personId: Id, scope: ErasureScope): Promise<void> {
  await ctx.tx.delete(compensationOffCycleChange).where(and(
    eq(compensationOffCycleChange.organizationId, ctx.organization.id),
    eq(compensationOffCycleChange.personId, personId),
    eq(compensationOffCycleChange.legalEntityId, scope.legalEntityId),
  ));
}
