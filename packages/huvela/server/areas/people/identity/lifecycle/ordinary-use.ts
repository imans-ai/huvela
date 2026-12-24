/**
 * Whether a Person's record is in ordinary use, as a condition in SQL: the read-time twin of the
 * retention transitions (`retention.ts`, `domain/stages.ts`). A Person is reached through a
 * relationship only while some relationship of theirs with the same Legal Entity is a draft, in
 * force, still to start or inside the operational window after its last day; through the
 * Person-level row only while they have no relationship at all or one such relationship anywhere.
 *
 * The persons and relationships groups put these conditions into the Person reach, so a restricted
 * record leaves search, the people list, its worklists and the Person Record on the day the window
 * runs out, whether or not the due work has run yet. The retained-record read (`retained.ts`) is the
 * one path back, under `huvela.people.retained_read` with a logged reason.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { OperationContext } from '../../../../kernel/http';
import { peopleRelationship } from '../../relationships/core/schema';
import { personToday } from '../persons/kinds';
import { peopleSetting } from '../persons/schema';
import { DEFAULT_OPERATIONAL_WINDOW_DAYS } from './domain/stages';

const WINDOW_KEY = 'identity-lifecycle.operational_window_days';

/** The Organization's operational window in days, as an SQL expression. */
function windowDays(ctx: OperationContext): SQL {
  return sql`coalesce((select case when jsonb_typeof(${peopleSetting.value}) = 'number' then (${peopleSetting.value} #>> '{}')::int end
    from ${peopleSetting} where ${peopleSetting.organizationId} = ${ctx.organization.id} and ${peopleSetting.key} = ${WINDOW_KEY}), ${DEFAULT_OPERATIONAL_WINDOW_DAYS})`;
}

/** Some relationship of the Person (with the Legal Entity, when given) keeps the record in ordinary use today. */
function usedBy(ctx: OperationContext, input: { person: AnyPgColumn | SQL; legalEntity?: AnyPgColumn | SQL }): SQL {
  const today = personToday(ctx);
  return sql`exists (select 1 from ${peopleRelationship} as "in_use"
    where "in_use"."organization_id" = ${ctx.organization.id} and "in_use"."person_id" = ${input.person}
      ${input.legalEntity ? sql`and "in_use"."legal_entity_id" = ${input.legalEntity}` : sql``}
      and "in_use"."record_state" in ('draft', 'confirmed')
      and ("in_use"."end_date" is null or "in_use"."end_date" + ${windowDays(ctx)} >= ${today}::date))`;
}

/** For a relationship row: its Person's record with that Legal Entity is in ordinary use. */
export function relationshipInOrdinaryUse(ctx: OperationContext, input: { person: AnyPgColumn | SQL; legalEntity: AnyPgColumn | SQL }): SQL {
  return usedBy(ctx, input);
}

/** For a Person row: the Person has no relationship, or one that keeps their record in ordinary use. */
export function personInOrdinaryUse(ctx: OperationContext, input: { person: AnyPgColumn | SQL }): SQL {
  return sql`(not exists (select 1 from ${peopleRelationship} as "any_relationship"
    where "any_relationship"."organization_id" = ${ctx.organization.id} and "any_relationship"."person_id" = ${input.person}) or ${usedBy(ctx, input)})`;
}
