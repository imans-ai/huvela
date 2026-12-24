/**
 * How a merge of two Persons moves the Person ids the questionnaire engine stores: an admission to
 * a Collection goes to the survivor, unless the survivor was admitted to the same Collection about
 * the same thing, when the absorbed Person's admission stays as it was. A response is immutable:
 * its respondent stays as recorded and resolves through the absorbed Person's tombstone.
 */
import { and, eq, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { participation, response } from './schema';

const survivor = alias(participation, 'survivor_participation');

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const twin = ctx.tx.select({ one: sql`1` }).from(survivor).where(and(
    eq(survivor.organizationId, participation.organizationId),
    eq(survivor.collectionId, participation.collectionId),
    eq(survivor.personId, input.to),
    sql`${survivor.aboutKind} is not distinct from ${participation.aboutKind}`,
    sql`${survivor.aboutId} is not distinct from ${participation.aboutId}`,
  ));
  await ctx.tx.update(participation).set({ personId: input.to })
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.personId, input.from), notExists(twin)));
}

export const questionnaireMergeRepoint: MergeRepoint = { module: 'questionnaire', moves: [participation.personId], keeps: [response.respondentPersonId], repoint };
