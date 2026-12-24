/**
 * How a merge of two Persons moves the Person ids the approvals module stores: the subject anchor
 * and the requester of an Approval Case, the persons it excludes from deciding, the approver of a
 * step, and both sides of an Approver Substitute (a substitution that would make the survivor their
 * own Substitute is dropped). Decisions are immutable evidence: who decided stays as recorded and
 * resolves through the absorbed Person's tombstone.
 */
import { and, eq, or, sql } from 'drizzle-orm';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { approvalCase, approvalDecision, approvalStep, approverSubstitute } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = ctx.organization.id;
  await ctx.tx.update(approvalCase).set({ personId: input.to }).where(and(eq(approvalCase.organizationId, organization), eq(approvalCase.personId, input.from)));
  await ctx.tx.update(approvalCase).set({ subjectId: input.to })
    .where(and(eq(approvalCase.organizationId, organization), sql`${approvalCase.subjectKind} = 'person'`, eq(approvalCase.subjectId, input.from)));
  await ctx.tx.update(approvalCase).set({ requesterPersonId: input.to })
    .where(and(eq(approvalCase.organizationId, organization), eq(approvalCase.requesterPersonId, input.from)));
  const naming = JSON.stringify([input.from]);
  await ctx.tx.update(approvalCase)
    .set({ excludedPersons: sql`(select coalesce(jsonb_agg(distinct case when value = to_jsonb(${input.from}::text) then to_jsonb(${input.to}::text) else value end), '[]'::jsonb) from jsonb_array_elements(${approvalCase.excludedPersons}))` })
    .where(and(eq(approvalCase.organizationId, organization), sql`${approvalCase.excludedPersons} @> ${naming}::jsonb`));
  await ctx.tx.update(approvalStep).set({ approverPersonId: input.to })
    .where(and(eq(approvalStep.organizationId, organization), eq(approvalStep.approverPersonId, input.from)));
  await ctx.tx.delete(approverSubstitute).where(and(
    eq(approverSubstitute.organizationId, organization),
    or(
      and(eq(approverSubstitute.approverPersonId, input.from), eq(approverSubstitute.substitutePersonId, input.to)),
      and(eq(approverSubstitute.approverPersonId, input.to), eq(approverSubstitute.substitutePersonId, input.from)),
    ),
  ));
  await ctx.tx.update(approverSubstitute).set({ approverPersonId: input.to })
    .where(and(eq(approverSubstitute.organizationId, organization), eq(approverSubstitute.approverPersonId, input.from)));
  await ctx.tx.update(approverSubstitute).set({ substitutePersonId: input.to })
    .where(and(eq(approverSubstitute.organizationId, organization), eq(approverSubstitute.substitutePersonId, input.from)));
}

export const approvalsMergeRepoint: MergeRepoint = {
  module: 'approvals',
  moves: [approvalCase.personId, approvalCase.requesterPersonId, approvalStep.approverPersonId, approverSubstitute.approverPersonId, approverSubstitute.substitutePersonId],
  keeps: [approvalDecision.actorPersonId, approvalDecision.onBehalfOfPersonId],
  repoint,
};
