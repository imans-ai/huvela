/**
 * The group's contributions to the people area's frames, each the server half of a client control
 * under the same id:
 *
 * - the people list's worklist `relationships-chains.leaving` (a last day today or in the next
 *   sixty days) and filter `relationships-chains.succession` (relationships that follow a
 *   predecessor, by succession kind); the core group's status filter already finds the ended ones,
 *   which stay in HR populations;
 * - the Person Record's header badges: "Leaving on <date>" or "Former worker".
 *
 * Every condition is an `exists` over the viewer's own population of relationships, so a Person is
 * matched only through a relationship the viewer may see.
 */
import { type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { OperationContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import type { PeopleListFilter, PeopleListWorklist, RecordBadge, RecordBadgeSource } from '../../identity/persons/ports';
import { relationshipPopulation } from '../core/access';
import { relationshipToday } from '../core/kinds';
import { SUCCESSION_KINDS, peopleRelationship } from '../core/schema';
import { isLeaving } from './domain/chains';
import { ENDING_BADGES, LEAVING_HORIZON_DAYS, LEAVING_WORKLIST, SUCCESSION_FILTER } from './keys';
import { chainOf } from './reads';

/** A Person (the outer query's column) with a relationship the viewer may see that satisfies `condition`. */
async function withRelationship(ctx: OperationContext, person: AnyPgColumn, condition: SQL): Promise<SQL> {
  const reached = await relationshipPopulation(ctx, 'huvela.people.view');
  return sql`exists (select 1 from ${peopleRelationship} where ${peopleRelationship.organizationId} = ${ctx.organization.id} and ${peopleRelationship.personId} = ${person} and (${reached}) and (${condition}))`;
}

export const leavingWorklist: PeopleListWorklist = {
  id: LEAVING_WORKLIST,
  condition(ctx, { person }) {
    const today = relationshipToday(ctx);
    const until = LocalDate.addDays(today, LEAVING_HORIZON_DAYS);
    return withRelationship(ctx, person, sql`${peopleRelationship.recordState} = 'confirmed' and ${peopleRelationship.endDate} >= ${today} and ${peopleRelationship.endDate} <= ${until}`);
  },
};

export const successionFilter: PeopleListFilter = {
  id: SUCCESSION_FILTER,
  condition(ctx, { value, person }) {
    if (value === 'any') return withRelationship(ctx, person, sql`${peopleRelationship.successionKind} is not null and ${peopleRelationship.recordState} <> 'cancelled'`);
    if (!(SUCCESSION_KINDS as readonly string[]).includes(value)) return sql`false`;
    return withRelationship(ctx, person, sql`${peopleRelationship.successionKind} = ${value} and ${peopleRelationship.recordState} <> 'cancelled'`);
  },
};

const KEY = 'huvela.people.relationships_chains.badges';

/** "Leaving on <date>" for a relationship the viewer sees ending soon; "Former worker" when all have ended. */
export const endingBadges: RecordBadgeSource = {
  id: ENDING_BADGES,
  async badges(ctx, viewer): Promise<readonly RecordBadge[]> {
    if (!viewer.classes.includes('employment')) return [];
    const chain = await chainOf(ctx, { personId: viewer.personId });
    if (chain.formerWorker) return [{ labelKey: `${KEY}.former_worker`, color: 'neutral' }];
    const leaving = chain.chapters.filter(chapter => isLeaving(chapter.end, chain.today, LEAVING_HORIZON_DAYS))
      .sort((a, b) => LocalDate.compare(a.end!, b.end!))[0];
    return leaving ? [{ labelKey: `${KEY}.leaving`, params: { date: leaving.end! }, color: 'warning' }] : [];
  },
};
