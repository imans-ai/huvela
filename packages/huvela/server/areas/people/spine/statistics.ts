/**
 * What the workforce-statistics activity (ADR 0162) lets the spine count, as predicates over
 * `people_relationship`:
 *
 * - `statisticsCounted`: the relationships whose Person has not objected to the activity (privacy's
 *   `countedInStatistics`), the only ones the spine keeps or returns.
 * - `restrictedRecord`: whether the relationship's personnel record is retained-restricted at its
 *   Legal Entity: its rows then count only in open-tier Metrics, which the engine decides from the
 *   row's `restricted` flag.
 *
 * Outside a composed server (a bare test context with no Processing Registry) nobody has objected
 * and nothing is restricted, as the relationship core reads the registry.
 */
import { type SQL, and, eq, inArray, not, sql } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { activeOnly, countedInStatistics, declarations } from '../../../kernel/privacy';
import { PERSONNEL_RECORD } from '../relationships/core/relationships';
import { peopleRelationship } from '../relationships/core/schema';
import { WORKFORCE_STATISTICS } from './keys';

const declared = (activity: string) => declarations().some(entry => entry.declaration.activity === activity);

/** The predicate over `people_relationship` that leaves out the Persons who objected. */
export function countedWhere(ctx: OperationContext): SQL {
  return declared(WORKFORCE_STATISTICS) ? countedInStatistics(ctx, { activity: WORKFORCE_STATISTICS, person: peopleRelationship.personId }) : sql`true`;
}

/** Whether the row's personnel record is retained-restricted, as a column of a query over `people_relationship`. */
export function restrictedRecord(ctx: OperationContext): SQL<boolean> {
  if (!declared(PERSONNEL_RECORD)) return sql<boolean>`false`;
  return sql<boolean>`${not(activeOnly(ctx, { activity: PERSONNEL_RECORD, person: peopleRelationship.personId, legalEntity: peopleRelationship.legalEntityId }))}`;
}

/** The relationships asked whose Person has not objected to workforce statistics. */
export async function statisticsCounted(ctx: OperationContext, relationshipIds: readonly Id[]): Promise<Set<Id>> {
  if (relationshipIds.length === 0) return new Set();
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...relationshipIds]), countedWhere(ctx)));
  return new Set(rows.map(row => row.id));
}
