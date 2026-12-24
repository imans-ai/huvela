/**
 * The group's worklists of the specialist people list (the persons group's frame), each the server
 * half of a client entry under the same id:
 *
 * - `identity-dependants.evidence_due`: Persons with an active Designation whose evidence is due
 *   within 30 days or overdue (the read-time side of `people.designationEvidenceDue`);
 * - `identity-dependants.disposal`: Persons with a Dependant that has had no Designation in force
 *   for 90 days, proposed for disposal.
 *
 * The list applies the viewer's population; these conditions only narrow it.
 */
import { sql } from 'drizzle-orm';
import { LocalDate } from '../../../../kernel/time';
import type { PeopleListWorklist } from '../persons/ports';
import { DUE_SOON_DAYS, UNDESIGNATED_DISPOSAL_DAYS } from './domain/dependants';
import { dependantsToday } from './kinds';
import { peopleDependant, peopleDependantDesignation } from './schema';

export const EVIDENCE_DUE = 'identity-dependants.evidence_due';
export const DISPOSAL_PROPOSED = 'identity-dependants.disposal';

export const evidenceDue: PeopleListWorklist = {
  id: EVIDENCE_DUE,
  condition: (ctx, { person }) => {
    const until = LocalDate.addDays(dependantsToday(ctx), DUE_SOON_DAYS);
    return sql`exists (select 1 from ${peopleDependantDesignation} where ${peopleDependantDesignation.organizationId} = ${ctx.organization.id} and ${peopleDependantDesignation.personId} = ${person} and ${peopleDependantDesignation.state} = 'active' and ${peopleDependantDesignation.evidenceDueOn} <= ${until})`;
  },
};

export const disposalProposed: PeopleListWorklist = {
  id: DISPOSAL_PROPOSED,
  condition: (ctx, { person }) => {
    const since = LocalDate.addDays(dependantsToday(ctx), -UNDESIGNATED_DISPOSAL_DAYS);
    return sql`exists (select 1 from ${peopleDependant} where ${peopleDependant.organizationId} = ${ctx.organization.id} and ${peopleDependant.personId} = ${person} and ${peopleDependant.state} = 'active' and ${peopleDependant.createdAt}::date <= ${since} and not exists (select 1 from ${peopleDependantDesignation} where ${peopleDependantDesignation.organizationId} = ${peopleDependant.organizationId} and ${peopleDependantDesignation.dependantId} = ${peopleDependant.id} and ${peopleDependantDesignation.state} = 'active' and (${peopleDependantDesignation.validTo} is null or ${peopleDependantDesignation.validTo} >= ${since})))`;
  },
};
