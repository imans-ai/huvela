/**
 * Processing Registry declarations of operation group `identity/lifecycle` of the `people` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `people.merges`: the record of each merge of two Persons: who was merged into whom, why
 *   (`personal_identity`: the reason may describe the people) and who merged them (`directory`).
 *   Default basis: the contract (the personnel record must be accurate); kept with the personnel
 *   record (`labour.records`). The export returns the merges the Person was part of; disposal of
 *   the survivor's record deletes them whole (the rows are immutable otherwise).
 *
 * This group also moves the other declarations' records through their retention states when a
 * Person's relationships end (`retention.ts`). Its periods (the 180-day operational window, the
 * cancelled pre-hire at cancellation) are defaults listed for specialist validation. Not legal
 * advice.
 */
import { and, eq, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleMerge } from './schema';

async function exportMerges(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleMerge)
    .where(and(eq(peopleMerge.organizationId, ctx.organization.id), or(eq(peopleMerge.survivorId, personId), eq(peopleMerge.absorbedId, personId))));
  return rows.map(row => ({ id: row.id, survivorId: row.survivorId, absorbedId: row.absorbedId, reason: row.reason, mergedAt: row.createdAt }));
}

async function eraseMerges(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleMerge).where(and(eq(peopleMerge.organizationId, ctx.organization.id), eq(peopleMerge.survivorId, personId)));
}

export const privacy = [
  {
    activity: 'people.merges',
    purposeKey: 'huvela.people.identity_lifecycle.privacy.merges',
    dataClasses: ['personal_identity', 'directory'],
    tables: [peopleMerge],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportMerges,
    erase: eraseMerges,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
