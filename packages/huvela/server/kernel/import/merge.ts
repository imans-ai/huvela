/**
 * How a merge of two Persons moves the Person ids the import kernel stores: the Person a staged row
 * is about, so a run's preview and revert follow the survivor.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { importRow } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  await ctx.tx.update(importRow).set({ personId: input.to }).where(and(eq(importRow.organizationId, ctx.organization.id), eq(importRow.personId, input.from)));
}

export const importMergeRepoint: MergeRepoint = { module: 'import', moves: [importRow.personId], repoint };
