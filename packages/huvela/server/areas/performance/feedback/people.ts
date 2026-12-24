/**
 * What the `feedback` group asks of people: the viewer's Person, a recipient's relationships in
 * force, who manages a relationship today, a manager's direct reports and display names. Every
 * answer is as of the day of the call ("as of the read"). Internal to the group.
 */
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { linkedPersonOf } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { refuse } from './common';

/** Today as the group reads it: the reporting line follows the present (ADR 0016). */
export const todayOf = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

/** The viewer's Person; a viewer linked to none is refused (`not_linked`). */
export async function viewerPerson(ctx: OperationContext): Promise<Id> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('no_access', 'not_linked');
  return personId;
}

/** A Person's relationships in force today. */
export async function activeRelationships(ctx: OperationContext, personId: Id): Promise<readonly EmploymentFacts[]> {
  return people(ctx).relationshipsOf(ctx, { personId, on: todayOf(ctx) });
}

/** The Person who manages a relationship today (the line manager), if any. */
export async function managerPersonOf(ctx: OperationContext, relationshipId: Id): Promise<Id | null> {
  const found = await people(ctx).managerOf(ctx, { relationshipId, on: todayOf(ctx) });
  if (!found.relationshipId) return null;
  return (await people(ctx).employment(ctx, { relationshipId: found.relationshipId }))?.personId ?? null;
}

/**
 * The condition "this relationship reports directly to the Person today" on a column of
 * relationship ids, Acting Managers included; `null` when the Person holds no relationship today.
 */
export async function managedWhere(ctx: OperationContext, personId: Id, column: AnyPgColumn): Promise<SQL | null> {
  const on = todayOf(ctx);
  const own = (await people(ctx).relationshipsOf(ctx, { personId, on })).map(item => item.relationshipId);
  if (own.length === 0) return null;
  return people(ctx).reportingLineWhere(ctx, { managerRelationshipIds: own, on, depth: 1, column });
}

/** Everyday display names of some Persons; an unknown one is left out. */
export async function namesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, string>> {
  const ids = [...new Set(personIds)];
  if (ids.length === 0) return new Map();
  return people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' });
}
