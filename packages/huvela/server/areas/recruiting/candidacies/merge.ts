/**
 * Moving a candidate's records when the people area merges two Persons. It runs inside the merge's
 * transaction and leaves no reference to the absorbed Person in recruiting.
 *
 * - Two Candidacies of the two Persons on one Opening are folded into the older one: the other stays
 *   as it was (its transitions and submissions are immutable), marked as folded into it, and its
 *   notes and Messages move to it. Folded Candidacies are never listed or counted again.
 * - The absorbed Person's Talent Profile moves to the survivor when the survivor has none; when both
 *   have one, the survivor's keeps its content and gains the other's tags, and its CV when it has
 *   none, and the absorbed profile is removed.
 *
 * A merge is not refused while either Candidacy has an open Offer.
 */
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { recruitingMessage } from '../messages/schema';
import { recruitingTalentProfile } from '../talent/schema';
import { recruitingCandidacy, recruitingCandidacyNote } from './schema';

export async function repointCandidates(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const of = ctx.organization.id;
  const absorbed = await ctx.tx.select().from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, of), eq(recruitingCandidacy.personId, input.from), isNull(recruitingCandidacy.foldedIntoId)))
    .orderBy(asc(recruitingCandidacy.createdAt));
  for (const row of absorbed) {
    const [survivor] = await ctx.tx.select().from(recruitingCandidacy).where(and(
      eq(recruitingCandidacy.organizationId, of),
      eq(recruitingCandidacy.openingId, row.openingId),
      eq(recruitingCandidacy.personId, input.to),
      isNull(recruitingCandidacy.foldedIntoId),
    ));
    if (!survivor) continue;
    const keep = survivor.createdAt <= row.createdAt ? survivor : row;
    const drop = keep === survivor ? row : survivor;
    await ctx.tx.update(recruitingCandidacy).set({ foldedIntoId: keep.id, version: drop.version + 1 })
      .where(and(eq(recruitingCandidacy.organizationId, of), eq(recruitingCandidacy.id, drop.id)));
    await ctx.tx.update(recruitingCandidacyNote).set({ candidacyId: keep.id })
      .where(and(eq(recruitingCandidacyNote.organizationId, of), eq(recruitingCandidacyNote.candidacyId, drop.id)));
    await ctx.tx.update(recruitingMessage).set({ candidacyId: keep.id })
      .where(and(eq(recruitingMessage.organizationId, of), eq(recruitingMessage.candidacyId, drop.id)));
  }
  await ctx.tx.update(recruitingCandidacy).set({ personId: input.to }).where(and(eq(recruitingCandidacy.organizationId, of), eq(recruitingCandidacy.personId, input.from)));
  await ctx.tx.update(recruitingMessage).set({ personId: input.to }).where(and(eq(recruitingMessage.organizationId, of), eq(recruitingMessage.personId, input.from)));
  const [from] = await ctx.tx.select().from(recruitingTalentProfile).where(and(eq(recruitingTalentProfile.organizationId, of), eq(recruitingTalentProfile.personId, input.from)));
  if (!from) return;
  const [to] = await ctx.tx.select().from(recruitingTalentProfile).where(and(eq(recruitingTalentProfile.organizationId, of), eq(recruitingTalentProfile.personId, input.to)));
  if (!to) {
    await ctx.tx.update(recruitingTalentProfile).set({ personId: input.to, version: from.version + 1 }).where(and(eq(recruitingTalentProfile.organizationId, of), eq(recruitingTalentProfile.id, from.id)));
    return;
  }
  await ctx.tx.update(recruitingTalentProfile).set({
    tags: [...new Set([...to.tags, ...from.tags])],
    cvDocumentId: to.cvDocumentId ?? from.cvDocumentId,
    version: to.version + 1,
  }).where(and(eq(recruitingTalentProfile.organizationId, of), eq(recruitingTalentProfile.id, to.id)));
  await ctx.tx.delete(recruitingTalentProfile).where(and(eq(recruitingTalentProfile.organizationId, of), eq(recruitingTalentProfile.id, from.id)));
}
