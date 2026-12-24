/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, inside it). The Person row stays as a
 * tombstone so that references hold.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleCivilIdentity, peoplePersonIdentifier } from './schema';

/** A row without the keys that say nothing about the Person. */
const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

/** Every civil identity row of the Person, believed or superseded, oldest first. */
export async function exportCivilIdentity(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleCivilIdentity)
    .where(and(eq(peopleCivilIdentity.organizationId, ctx.organization.id), eq(peopleCivilIdentity.subjectId, personId)))
    .orderBy(asc(peopleCivilIdentity.recordedAt), asc(peopleCivilIdentity.validFrom));
  return rows.map(row => without(row, ['organizationId', 'searchText']));
}

/** Every identifier of the Person, corrected ones included. */
export async function exportIdentifiers(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peoplePersonIdentifier)
    .where(and(eq(peoplePersonIdentifier.organizationId, ctx.organization.id), eq(peoplePersonIdentifier.personId, personId)))
    .orderBy(asc(peoplePersonIdentifier.createdAt));
  return rows.map(row => without(row, ['organizationId']));
}

export async function eraseCivilIdentity(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleCivilIdentity)
    .where(and(eq(peopleCivilIdentity.organizationId, ctx.organization.id), eq(peopleCivilIdentity.subjectId, personId)));
}

export async function eraseIdentifiers(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peoplePersonIdentifier)
    .where(and(eq(peoplePersonIdentifier.organizationId, ctx.organization.id), eq(peoplePersonIdentifier.personId, personId)));
}
