/**
 * The group's contribution to the specialist people list (the persons group's frame): the worklist
 * `management.manager_missing`, the server half of the client worklist of the same id. It lists the
 * Persons with a relationship the viewer may see that nobody manages today although it is not the
 * top of the tree (an explicit manager who left, a unit with no head up to the root), read from the
 * projection, so a stalled tick of `people.managerMissing` still shows them. Nothing is reassigned.
 */
import { sql } from 'drizzle-orm';
import type { PeopleListWorklist } from '../identity/persons/ports';
import { relationshipPopulation } from '../relationships/core/access';
import { peopleRelationship } from '../relationships/core/schema';
import { managementToday } from './kinds';
import { peopleReportingEdge } from './schema';

export const MANAGER_MISSING = 'management.manager_missing';

export const managerMissing: PeopleListWorklist = {
  id: MANAGER_MISSING,
  async condition(ctx, { person }) {
    const today = managementToday(ctx);
    const reached = await relationshipPopulation(ctx, 'huvela.people.view');
    return sql`exists (select 1 from ${peopleRelationship} where ${peopleRelationship.organizationId} = ${ctx.organization.id} and ${peopleRelationship.personId} = ${person} and (${reached})
      and exists (select 1 from ${peopleReportingEdge} as "missing_edge" where "missing_edge"."organization_id" = ${ctx.organization.id}
        and "missing_edge"."report_relationship_id" = ${peopleRelationship.id} and "missing_edge"."missing"
        and "missing_edge"."valid_from" <= ${today} and ("missing_edge"."valid_to" is null or "missing_edge"."valid_to" > ${today})))`;
  },
};
