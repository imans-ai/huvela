/**
 * The External Party badge of the Directory card (a badge for non-employee kinds): the one
 * column this group adds to the Directory's allow-listed query. The Directory group selects it
 * beside its other columns; nothing else of this group is read there.
 *
 * Only the External Party's name is exposed, and only for a contractor or an external worker:
 * never the identifier, the contact, the Contract Coordinator or a Classification Review.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { LocalDate } from '../../../../kernel/time';
import { peopleContractTerms, peopleRelationship } from '../core/schema';
import { NON_EMPLOYEE_KINDS } from './domain/guardrails';
import { peopleExternalParty } from './party-schema';

/**
 * The badge of the relationship in `relationship` on `date`: the name of the External Party its
 * contract terms name, when it is of a non-employee kind; `null` otherwise. A scalar subquery for
 * the select list of the Directory's query.
 */
export function externalPartyBadge(relationship: AnyPgColumn, date: LocalDate): SQL<string | null> {
  const kinds = sql.join(NON_EMPLOYEE_KINDS.map(kind => sql`${kind}`), sql`, `);
  return sql<string | null>`(
    select "party"."name" from ${peopleContractTerms} as "terms"
      join ${peopleExternalParty} as "party" on "party"."organization_id" = "terms"."organization_id" and "party"."id" = "terms"."external_party_id"
      join ${peopleRelationship} as "badged" on "badged"."organization_id" = "terms"."organization_id" and "badged"."id" = "terms"."subject_id"
    where "terms"."subject_id" = ${relationship} and "badged"."kind" in (${kinds})
      and "terms"."superseded_at" is null and "terms"."valid_from" <= ${date} and ("terms"."valid_to" is null or "terms"."valid_to" > ${date})
    limit 1)`;
}
