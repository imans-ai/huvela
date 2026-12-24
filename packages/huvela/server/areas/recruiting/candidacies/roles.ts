/**
 * What the candidacies group tells the people area about candidates: who holds the derived role
 * `candidate` (a Person with an active Candidacy in ordinary use; the talent group answers for the
 * pool's members), and the Person Record tab "Selection history", listed only for a viewer
 * who reaches a Candidacy of the Person as a recruiter.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { inOrdinaryUse } from './access';
import { SELECTION_HISTORY_TAB } from './kinds';
import { reachesCandidacyOf } from './reads';
import { recruitingCandidacy } from './schema';

/** The Persons of `personIds` with an active Candidacy. */
export async function candidateHolders(ctx: OperationContext, input: { readonly personIds: readonly Id[] }): Promise<ReadonlySet<Id>> {
  if (input.personIds.length === 0) return new Set();
  const rows = await ctx.tx.selectDistinct({ personId: recruitingCandidacy.personId }).from(recruitingCandidacy).where(and(
    eq(recruitingCandidacy.organizationId, ctx.organization.id),
    inArray(recruitingCandidacy.personId, [...new Set(input.personIds)]),
    eq(recruitingCandidacy.state, 'active'),
    inOrdinaryUse(ctx),
  ));
  return new Set(rows.map(row => row.personId));
}

/** The Person Record tab's rule: shown to a viewer who reaches one of the Person's Candidacies as a recruiter. */
export const selectionHistoryTab = {
  id: SELECTION_HISTORY_TAB,
  visible: async (ctx: OperationContext, viewer: { readonly personId: Id; readonly self: boolean }): Promise<boolean> => !viewer.self && reachesCandidacyOf(ctx, viewer.personId),
};
