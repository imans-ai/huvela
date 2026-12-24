/** Access-request export of the `handoff` group: the person's Time Quantities in every revision. */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { worktimeTimeQuantity } from './schema';

export async function exportQuantities(ctx: OperationContext, personId: Id): Promise<unknown> {
  return ctx.tx.select({
    handoffId: worktimeTimeQuantity.handoffId,
    relationshipId: worktimeTimeQuantity.relationshipId,
    competence: worktimeTimeQuantity.competence,
    sheetVersion: worktimeTimeQuantity.sheetVersion,
    kind: worktimeTimeQuantity.kind,
    unit: worktimeTimeQuantity.unit,
    value: worktimeTimeQuantity.value,
    dimensions: worktimeTimeQuantity.dimensions,
    origin: worktimeTimeQuantity.origin,
    originCompetence: worktimeTimeQuantity.originCompetence,
  }).from(worktimeTimeQuantity)
    .where(and(eq(worktimeTimeQuantity.organizationId, ctx.organization.id), eq(worktimeTimeQuantity.personId, personId)))
    .orderBy(asc(worktimeTimeQuantity.competence), asc(worktimeTimeQuantity.kind));
}
