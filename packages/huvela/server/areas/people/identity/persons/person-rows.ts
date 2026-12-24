/**
 * The `people_person` row as the group's commands need it: found (and locked) within the
 * Organization, and its version raised by every change to the Person or its civil identity.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { notFound } from './errors';
import { peoplePerson } from './schema';

export type PersonRow = typeof peoplePerson.$inferSelect;

/** The Person, or `not_found`. With `lock`, the row is locked until the command commits (one writer at a time). */
export async function findPerson(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PersonRow> {
  const query = ctx.tx.select().from(peoplePerson)
    .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('person');
  return row;
}

/** Raises the Person's version after a change, for `If-Match`. */
export async function raiseVersion(ctx: CommandContext, row: PersonRow): Promise<number> {
  const version = row.version + 1;
  await ctx.tx.update(peoplePerson).set({ version }).where(eq(peoplePerson.id, row.id));
  return version;
}
