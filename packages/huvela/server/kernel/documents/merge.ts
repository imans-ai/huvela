/**
 * How a merge of two Persons moves the Person ids the documents module stores: the Person of a
 * Document, of a Document Request and of an Acceptance Request, and a policy's member list (a
 * Person already listed keeps one row). Acceptances, signers and acceptances given on someone's
 * behalf are immutable evidence: they stay as recorded and resolve through the absorbed Person's
 * tombstone.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import type { MergeRepoint } from '../people-port';
import { acceptance, acceptanceOnBehalf, acceptanceRequest, document, documentPolicyMember, documentRequest, documentSigner } from './schema';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const organization = ctx.organization.id;
  await ctx.tx.update(document).set({ personId: input.to }).where(and(eq(document.organizationId, organization), eq(document.personId, input.from)));
  await ctx.tx.update(documentRequest).set({ personId: input.to }).where(and(eq(documentRequest.organizationId, organization), eq(documentRequest.personId, input.from)));
  await ctx.tx.update(acceptanceRequest).set({ personId: input.to }).where(and(eq(acceptanceRequest.organizationId, organization), eq(acceptanceRequest.personId, input.from)));
  const listed = ctx.tx.select({ policyId: documentPolicyMember.policyId }).from(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, organization), eq(documentPolicyMember.personId, input.to)));
  await ctx.tx.delete(documentPolicyMember)
    .where(and(eq(documentPolicyMember.organizationId, organization), eq(documentPolicyMember.personId, input.from), inArray(documentPolicyMember.policyId, listed)));
  await ctx.tx.update(documentPolicyMember).set({ personId: input.to })
    .where(and(eq(documentPolicyMember.organizationId, organization), eq(documentPolicyMember.personId, input.from)));
}

export const documentsMergeRepoint: MergeRepoint = {
  module: 'documents',
  moves: [document.personId, documentRequest.personId, acceptanceRequest.personId, documentPolicyMember.personId],
  keeps: [acceptance.personId, documentSigner.personId, acceptanceOnBehalf.personId, acceptanceOnBehalf.recordedByPersonId],
  repoint,
};
