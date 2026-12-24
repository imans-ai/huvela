/**
 * The group's contributions to the specialist people list (the persons group's frame), each the
 * server half of a client control under the same id:
 *
 * - filters `relationships-core.status` (active, pre-hire, ended, cancelled, draft) and
 *   `relationships-core.legal_entity` (a Legal Entity id), each one value or a comma list of them,
 *   any of which matches;
 * - worklists `relationships-core.unconfirmed_starts` (drafts starting within two weeks or already
 *   overdue) and `relationships-core.terms_ending` (watched ends within the lead time);
 * - columns `relationships-core.status` and `relationships-core.legal_entity`.
 *
 * Every condition is an `exists` over the viewer's own population of relationships, so a Person is
 * matched, counted and shown only through a relationship the viewer may see: a second
 * relationship outside the population never decides whether a Person appears.
 */
import { type SQL, inArray, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { PeopleListColumn, PeopleListFilter, PeopleListWorklist } from '../../identity/persons/ports';
import { settingValue } from '../../identity/persons/settings';
import { relationshipPopulation } from './access';
import { relationshipCells } from './employment';
import { relationshipToday } from './kinds';
import { peopleContractTerms, peopleRelationship } from './schema';
import { termEndingLeadDaysSetting } from './settings';

export const STATUS_FILTER = 'relationships-core.status';
export const LEGAL_ENTITY_FILTER = 'relationships-core.legal_entity';
export const UNCONFIRMED_STARTS = 'relationships-core.unconfirmed_starts';
export const TERMS_ENDING = 'relationships-core.terms_ending';
export const STATUS_COLUMN = 'relationships-core.status';
export const LEGAL_ENTITY_COLUMN = 'relationships-core.legal_entity';

/** How far ahead a draft counts as an unconfirmed start. */
const UPCOMING_DAYS = 14;
/** The lead time of the terms-ending worklist when the Organization set none (the `generic` pack's). */
const DEFAULT_LEAD_DAYS = 30;

/** A Person (the outer query's column) with a relationship the viewer may see that satisfies `condition`. */
async function withRelationship(ctx: OperationContext, person: AnyPgColumn, condition: SQL): Promise<SQL> {
  const reached = await relationshipPopulation(ctx, 'huvela.people.view');
  return sql`exists (select 1 from ${peopleRelationship} where ${peopleRelationship.organizationId} = ${ctx.organization.id} and ${peopleRelationship.personId} = ${person} and (${reached}) and (${condition}))`;
}

function stateCondition(state: string, today: LocalDate): SQL {
  switch (state) {
    case 'active':
      return sql`${peopleRelationship.recordState} = 'confirmed' and ${peopleRelationship.startDate} <= ${today} and (${peopleRelationship.endDate} is null or ${peopleRelationship.endDate} >= ${today})`;
    case 'pre_hire':
      return sql`${peopleRelationship.recordState} = 'confirmed' and ${peopleRelationship.startDate} > ${today}`;
    case 'ended':
      return sql`${peopleRelationship.recordState} = 'confirmed' and ${peopleRelationship.endDate} < ${today}`;
    case 'cancelled':
      return sql`${peopleRelationship.recordState} = 'cancelled'`;
    case 'draft':
      return sql`${peopleRelationship.recordState} = 'draft'`;
    default:
      return sql`false`;
  }
}

/** The values of a filter: one, or a comma list of them. */
const valuesOf = (value: string): string[] => [...new Set(value.split(',').map(item => item.trim()).filter(item => item !== ''))];

export const statusFilter: PeopleListFilter = {
  id: STATUS_FILTER,
  condition: (ctx, { value, person }) => {
    const today = relationshipToday(ctx);
    const states = valuesOf(value).map(state => stateCondition(state, today));
    return states.length === 0 ? sql`false` : withRelationship(ctx, person, or(...states) ?? sql`false`);
  },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const legalEntityFilter: PeopleListFilter = {
  id: LEGAL_ENTITY_FILTER,
  condition: (ctx, { value, person }) => {
    const ids = valuesOf(value).filter(id => UUID.test(id));
    return ids.length === 0 ? sql`false` : withRelationship(ctx, person, inArray(peopleRelationship.legalEntityId, ids as Id[]));
  },
};

export const unconfirmedStarts: PeopleListWorklist = {
  id: UNCONFIRMED_STARTS,
  condition: (ctx, { person }) => withRelationship(ctx, person, sql`${peopleRelationship.recordState} = 'draft' and ${peopleRelationship.startDate} <= ${LocalDate.addDays(relationshipToday(ctx), UPCOMING_DAYS)}`),
};

export const termsEnding: PeopleListWorklist = {
  id: TERMS_ENDING,
  async condition(ctx, { person }) {
    const today = relationshipToday(ctx);
    const until = LocalDate.addDays(today, (await settingValue(ctx, termEndingLeadDaysSetting)) ?? DEFAULT_LEAD_DAYS);
    const ending = sql`${peopleRelationship.recordState} = 'confirmed' and ${peopleRelationship.endDate} is null and exists (
      select 1 from ${peopleContractTerms} as "terms" where "terms"."organization_id" = ${peopleRelationship.organizationId} and "terms"."subject_id" = ${peopleRelationship.id}
        and "terms"."superseded_at" is null and "terms"."valid_from" <= ${today} and ("terms"."valid_to" is null or "terms"."valid_to" > ${today})
        and "terms"."planned_end" >= ${today} and "terms"."planned_end" <= ${until})`;
    return withRelationship(ctx, person, ending);
  },
};

async function cellsOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, unknown>> {
  return relationshipCells(ctx, personIds);
}

export const statusColumn: PeopleListColumn = { id: STATUS_COLUMN, values: cellsOf };
export const legalEntityColumn: PeopleListColumn = { id: LEGAL_ENTITY_COLUMN, values: cellsOf };
