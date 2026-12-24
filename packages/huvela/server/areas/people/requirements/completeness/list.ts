/**
 * The group's contributions to the people list and the Person Record (the persons group's
 * frames):
 *
 * - worklist `requirements-completeness.incomplete`: Persons with a relationship the viewer reaches
 *   (a draft, or confirmed and not ended) whose confirmation set has a finding that blocks;
 * - the record badge "incomplete record" with the count of blocking findings.
 *
 * Completeness is computed, never stored, so the worklist evaluates the viewer's relationships and
 * matches their Persons; a relationship outside the population never decides whether a Person
 * appears.
 */
import { and, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { PeopleListWorklist, RecordBadgeSource } from '../../identity/persons/ports';
import { relationshipPopulation } from '../../relationships/core/access';
import { peopleRelationship } from '../../relationships/core/schema';
import { VIEW, requirementsToday } from '../documents/kinds';
import { CONFIRMATION, completenessOf, findingsOf } from './completeness';

export const INCOMPLETE_RECORDS = 'requirements-completeness.incomplete';

/** The Persons with an incomplete relationship the viewer reaches. */
async function incompletePersons(ctx: OperationContext): Promise<Id[]> {
  const today = requirementsToday(ctx);
  const reached = await relationshipPopulation(ctx, VIEW);
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      inArray(peopleRelationship.recordState, ['draft', 'confirmed']),
      or(isNull(peopleRelationship.endDate), gte(peopleRelationship.endDate, today)),
      sql`${reached}`,
    ));
  const findings = await findingsOf(ctx, { relationshipIds: rows.map(row => row.id), purpose: CONFIRMATION, date: today });
  const persons = new Set<Id>();
  for (const row of rows) {
    if ((findings.get(row.id) ?? []).some(finding => finding.severity === 'block')) persons.add(row.personId);
  }
  return [...persons];
}

export const incompleteRecords: PeopleListWorklist = {
  id: INCOMPLETE_RECORDS,
  async condition(ctx, { person }) {
    const ids = await incompletePersons(ctx);
    return ids.length === 0 ? sql`false` : inArray(person, ids);
  },
};

export const completenessBadge: RecordBadgeSource = {
  id: 'requirements-completeness.badge',
  async badges(ctx, viewer) {
    if (!viewer.self && !viewer.can(VIEW)) return [];
    const view = await completenessOf(ctx, { personId: viewer.personId });
    const blocking = view.relationships.reduce((sum, item) => sum + item.blocking, 0);
    if (blocking === 0) return [];
    return [{ labelKey: 'huvela.people.requirements_completeness.badge', params: { count: blocking }, color: 'warning' }];
  },
};
