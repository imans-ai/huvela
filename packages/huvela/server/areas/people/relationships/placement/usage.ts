/**
 * The `people` answer to `org.usage` (ADR 0016 item 1): which units, Jobs and Cost Centres an
 * assignment or a Cost Allocation still points at on or after a date, so `org` refuses to close or
 * deactivate them. A row counts while it holds on that date or later and its relationship has not
 * ended before it (`usedAfter`); a cancelled relationship has no row in force. Position holders are
 * answered by the `positions` group. Registered from the group's composition file with
 * `registerOrgUsage`.
 */
import { type SQL, and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { UsageAnswer, UsageFinding } from '../../../org';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import { peopleRelationship } from '../core/schema';
import { type PointingRow, usedAfter } from './domain/placement';
import { peopleAssignment, peopleCostAllocation } from './schema';

const KEY = 'huvela.people.relationships_placement.usage';

interface Pointing extends PointingRow {
  readonly relationshipId: Id;
  readonly targets: readonly Id[];
}

/** Rows not superseded, of a confirmed relationship, that may still hold on `after`. */
const reaching = (table: typeof peopleAssignment | typeof peopleCostAllocation, after: LocalDate): SQL => and(
  isNull(table.supersededAt),
  eq(peopleRelationship.recordState, 'confirmed'),
  or(isNull(table.validTo), sql`${table.validTo} > ${after}`),
)!;

/** One finding per record a row still points at, counting relationships. */
function findings(rows: readonly Pointing[], ids: readonly Id[], after: LocalDate, labelKey: string): UsageFinding[] {
  const counted = new Map<Id, Set<Id>>();
  for (const row of rows) {
    if (!usedAfter(row, after)) continue;
    for (const target of row.targets) {
      if (!ids.includes(target)) continue;
      counted.set(target, (counted.get(target) ?? new Set()).add(row.relationshipId));
    }
  }
  return [...counted].map(([id, relationships]) => ({ id, labelKey, count: relationships.size }));
}

export const placementUsage: UsageAnswer = async (ctx, { subject, ids, after }) => {
  if (ids.length === 0) return [];
  if (subject === 'unit' || subject === 'job') {
    const condition = subject === 'unit'
      ? inArray(peopleAssignment.unitId, [...ids])
      : or(inArray(peopleAssignment.jobId, [...ids]), inArray(peopleAssignment.functionJobId, [...ids]))!;
    const rows = await ctx.tx.select({
      relationshipId: peopleAssignment.subjectId,
      from: peopleAssignment.validFrom,
      to: peopleAssignment.validTo,
      unitId: peopleAssignment.unitId,
      jobId: peopleAssignment.jobId,
      functionJobId: peopleAssignment.functionJobId,
      relationshipEnd: peopleRelationship.endDate,
    }).from(peopleAssignment)
      .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleAssignment.organizationId), eq(peopleRelationship.id, peopleAssignment.subjectId)))
      .where(and(eq(peopleAssignment.organizationId, ctx.organization.id), reaching(peopleAssignment, after), condition));
    const pointing: Pointing[] = rows.map(row => ({
      ...row,
      targets: subject === 'unit' ? [row.unitId] : [row.jobId, ...(row.functionJobId ? [row.functionJobId] : [])],
    }));
    return findings(pointing, ids, after, `${KEY}.assignments`);
  }
  if (subject === 'cost_centre') {
    const condition = or(...ids.map(id => sql`${peopleCostAllocation.shares} @> ${JSON.stringify([{ costCentreId: id }])}::jsonb`))!;
    const rows = await ctx.tx.select({
      relationshipId: peopleCostAllocation.subjectId,
      from: peopleCostAllocation.validFrom,
      to: peopleCostAllocation.validTo,
      shares: peopleCostAllocation.shares,
      relationshipEnd: peopleRelationship.endDate,
    }).from(peopleCostAllocation)
      .innerJoin(peopleRelationship, and(eq(peopleRelationship.organizationId, peopleCostAllocation.organizationId), eq(peopleRelationship.id, peopleCostAllocation.subjectId)))
      .where(and(eq(peopleCostAllocation.organizationId, ctx.organization.id), reaching(peopleCostAllocation, after), condition));
    const pointing: Pointing[] = rows.map(row => ({ ...row, targets: row.shares.map(share => share.costCentreId) }));
    return findings(pointing, ids, after, `${KEY}.cost_allocations`);
  }
  return [];
};
