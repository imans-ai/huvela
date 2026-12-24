/**
 * The group's contributions to the specialist people list (the persons group's frame):
 *
 * - worklist `relationships-external.reviews_due`: contractors and external workers in force today
 *   with no Classification Review, an open one, or a next review date within thirty days. Shown
 *   only to holders of `huvela.classification_review.manage`, over their own population under that
 *   Permission, so neither the worklist nor its count reveals anything to anyone else;
 * - filter `relationships-external.external_party`: Persons whose relationship (one the viewer may
 *   see) names an External Party in its contract terms in force today.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import type { OperationContext } from '../../../../kernel/http';
import type { PeopleListFilter, PeopleListWorklist } from '../../identity/persons/ports';
import { relationshipPopulation } from '../core/access';
import { relationshipToday } from '../core/kinds';
import { peopleContractTerms, peopleRelationship } from '../core/schema';
import { NON_EMPLOYEE_KINDS } from './domain/guardrails';
import { REVIEW_DUE_LEAD_DAYS } from './domain/classification';
import { CLASSIFICATION_REVIEW_PERMISSION } from './reviews';
import { reviewDueCondition } from './review-rows';

export const REVIEWS_DUE = 'relationships-external.reviews_due';
export const EXTERNAL_PARTY_FILTER = 'relationships-external.external_party';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function withRelationship(ctx: OperationContext, person: AnyPgColumn, capability: PermissionCode, condition: SQL): Promise<SQL> {
  const reached = await relationshipPopulation(ctx, capability);
  return sql`exists (select 1 from ${peopleRelationship} where ${peopleRelationship.organizationId} = ${ctx.organization.id} and ${peopleRelationship.personId} = ${person} and (${reached}) and (${condition}))`;
}

const inForceToday = (ctx: OperationContext): SQL => {
  const today = relationshipToday(ctx);
  return sql`${peopleRelationship.recordState} = 'confirmed' and ${peopleRelationship.startDate} <= ${today} and (${peopleRelationship.endDate} is null or ${peopleRelationship.endDate} >= ${today})`;
};

const nonEmployee = sql`${peopleRelationship.kind} in (${sql.join(NON_EMPLOYEE_KINDS.map(kind => sql`${kind}`), sql`, `)})`;

export const reviewsDue: PeopleListWorklist = {
  id: REVIEWS_DUE,
  async condition(ctx, { person }) {
    if (!ctx.can(CLASSIFICATION_REVIEW_PERMISSION)) return sql`false`;
    const due = reviewDueCondition(ctx, peopleRelationship.id, relationshipToday(ctx), REVIEW_DUE_LEAD_DAYS);
    return withRelationship(ctx, person, CLASSIFICATION_REVIEW_PERMISSION, sql`${inForceToday(ctx)} and ${nonEmployee} and ${due}`);
  },
};

export const externalPartyFilter: PeopleListFilter = {
  id: EXTERNAL_PARTY_FILTER,
  condition(ctx, { value, person }) {
    if (!UUID.test(value)) return sql`false`;
    const today = relationshipToday(ctx);
    const names = sql`exists (
      select 1 from ${peopleContractTerms} as "terms" where "terms"."organization_id" = ${peopleRelationship.organizationId} and "terms"."subject_id" = ${peopleRelationship.id}
        and "terms"."superseded_at" is null and "terms"."valid_from" <= ${today} and ("terms"."valid_to" is null or "terms"."valid_to" > ${today})
        and ("terms"."external_party_id" = ${value} or "terms"."supervisor_party_id" = ${value}))`;
    return withRelationship(ctx, person, 'huvela.people.view', names);
  },
};
