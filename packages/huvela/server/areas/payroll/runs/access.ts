/**
 * How the area reaches people through the access module (a manager sees nothing of pay; a payroll
 * holder sees the relationships of their Grants). Every per-person read of a run goes through
 * `readWithAccess` with the person, relationship and Legal Entity columns of the row; this file
 * holds the shared pieces.
 */
import { and, eq } from 'drizzle-orm';
import { population } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { payrollInputFact } from '../inputs/schema';

export const factSubject = { person: payrollInputFact.personId, relationship: payrollInputFact.relationshipId, legalEntity: payrollInputFact.legalEntityId };

/** The relationships of a set the viewer reaches under `huvela.payroll.view` (a predicate only: no field is read). */
export async function reachableIn(ctx: OperationContext, setId: Id | null): Promise<ReadonlySet<Id>> {
  if (!setId) return new Set();
  const where = await population(ctx, { capability: 'huvela.payroll.view', subject: factSubject });
  const rows = await ctx.tx.selectDistinct({ relationshipId: payrollInputFact.relationshipId }).from(payrollInputFact)
    .where(and(eq(payrollInputFact.organizationId, ctx.organization.id), eq(payrollInputFact.setId, setId), where));
  return new Set(rows.map(row => row.relationshipId));
}

/** Display names of Persons, for rows the viewer already reaches. */
export async function namesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  if (personIds.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: [...new Set(personIds)], purpose: 'everyday' });
}
