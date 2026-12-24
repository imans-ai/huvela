/**
 * The two ways other areas hand a hire over to a Hiring Case (ADR 0075):
 *
 * - `openHiringFromPeople(ctx, { personId })`: the people area's new-person page has created the
 *   Person; the case opens `drafting` (or takes the Person's only draft) and the page goes to it.
 *   Registered with `registerJourneyHandover` from the composition file.
 * - `recruitingHandover`: the `recruiting.handover` seam, in the accepting transaction, idempotent
 *   on the offer. `start` drafts the relationship and opens the case; `amend` takes a newer offer
 *   revision before formalization (the hiring manager, the supplied Documents, the kit generated
 *   again for signature); `cancel` cancels the case, and the relationship through the people area
 *   so that its event fires. Recruiting wires it to its own port; it authorized
 *   its own command, so no hiring or people-management Permission is asked of the recruiter here.
 *
 * A change of the first day after acceptance is not taken here: the people area offers no revision
 * of a draft hire yet, so `amend` refuses it (`start_change_unavailable`) instead of drafting a
 * second relationship.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { auditSubject, authorizeHr, cancelCase, findCase, openCase, startOf, updateCase } from './cases';
import { HIRING_MANAGE, casePage, refuse } from './kinds';
import { regenerateKit } from './kit';
import type { HandoverAmendInput, HandoverCancelInput, HandoverStartInput, HandoverTarget, RecruitingHandover } from './ports';
import { journeysHiringCase } from './schema';

/** The people area's new-person page hands over: the case of the Person it just created. */
export async function openHiringFromPeople(ctx: CommandContext, input: { personId: Id }): Promise<{ caseId: Id; to: string }> {
  await authorizeHr(ctx, { personId: input.personId, relationshipId: null, legalEntityId: null }, HIRING_MANAGE);
  const opened = await openCase(ctx, { personId: input.personId, source: 'manual' });
  return { caseId: opened.caseId, to: casePage(opened.caseId) };
}

async function caseOfOffer(ctx: CommandContext, offerId: string) {
  const [found] = await ctx.tx.select().from(journeysHiringCase)
    .where(and(eq(journeysHiringCase.organizationId, ctx.organization.id), eq(journeysHiringCase.source, 'offer'), eq(journeysHiringCase.sourceRef, offerId)))
    .for('update');
  if (!found) throw refuse('domain_rule_violated', 'offer_not_handed_over', ['offerId']);
  return findCase(ctx, found.id, { lock: true });
}

const targetOf = (row: { id: Id; relationshipId: Id | null }): HandoverTarget => ({ caseId: row.id, relationshipId: row.relationshipId! });

export const recruitingHandover: RecruitingHandover = {
  async start(ctx: CommandContext, input: HandoverStartInput): Promise<HandoverTarget> {
    const opened = await openCase(ctx, {
      personId: input.personId,
      draft: {
        legalEntityId: input.legalEntityId,
        kind: input.kind,
        start: input.start,
        ...(input.contractTerms ? { contractTerms: input.contractTerms } : {}),
        ...(input.facts ? { facts: input.facts } : {}),
      },
      source: 'offer',
      sourceRef: input.offerId,
      sourceRevision: input.revision,
      hiringManagerPersonId: input.hiringManagerPersonId ?? null,
      documentIds: input.documentIds ?? [],
    }, true);
    return { caseId: opened.caseId, relationshipId: opened.relationshipId! };
  },

  async amend(ctx: CommandContext, input: HandoverAmendInput): Promise<HandoverTarget> {
    const row = await caseOfOffer(ctx, input.offerId);
    if (row.state === 'cancelled') throw refuse('domain_rule_violated', 'case_cancelled');
    if (row.state === 'formalized') throw refuse('domain_rule_violated', 'case_formalized');
    if (row.sourceRevision !== null && input.revision <= row.sourceRevision) return targetOf(row);
    if (input.start) {
      const start = await startOf(ctx, row);
      if (start === null || LocalDate.compare(start, input.start) !== 0) throw refuse('domain_rule_violated', 'start_change_unavailable', ['start']);
    }
    const after = await updateCase(ctx, row, {
      sourceRevision: input.revision,
      ...(input.hiringManagerPersonId !== undefined ? { hiringManagerPersonId: input.hiringManagerPersonId } : {}),
      ...(input.documentIds ? { suppliedDocumentIds: [...new Set([...row.suppliedDocumentIds, ...input.documentIds])] } : {}),
    });
    await recordAuditEvent(ctx, {
      action: 'journeys.hiring_case.amended',
      subject: auditSubject(row),
      changes: [{ table: journeysHiringCase, id: row.id, fields: [{ column: journeysHiringCase.sourceRevision, from: String(row.sourceRevision ?? ''), to: String(input.revision) }] }],
    });
    if (after.relationshipId) await regenerateKit(ctx, after, `Offer revision ${input.revision}`);
    return targetOf(after);
  },

  async cancel(ctx: CommandContext, input: HandoverCancelInput): Promise<HandoverTarget> {
    const row = await caseOfOffer(ctx, input.offerId);
    if (row.state === 'cancelled') return targetOf(row);
    return targetOf(await cancelCase(ctx, row, input.reason, true));
  },
};
