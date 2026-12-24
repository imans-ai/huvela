/**
 * How a merge moves the Person ids the `people` area itself stores ("keeps both histories"),
 * registered with the people port's re-pointing registry like every kernel module's.
 *
 * What makes the two records one human moves to the survivor: the Employment Relationships (with
 * everything hung on them: Movements, placement, history, Classification Reviews), the Identifiers
 * the survivor does not hold already, the Dependants and their Designations, the Visibility
 * Restrictions (a protection follows the human), and the references to the absorbed Person as an
 * assessor, a requester or a linked Dependant.
 *
 * The absorbed Person's own facts stay on its tombstone as its history: its civil identity,
 * contact and addresses (Timelines, never rewritten), immigration, profile, emergency contacts,
 * change requests and protected records. They resolve through `merged_into_id`.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { MergeRepoint } from '../../../../kernel/people-port';
import { peopleVisibilityRestriction } from '../../directory/schema';
import { peopleClassificationReview } from '../../relationships/external/schema';
import { peopleRelationship } from '../../relationships/core/schema';
import { peopleDependant, peopleDependantDesignation } from '../dependants/schema';
import { peopleAddress, peopleChangeRequest, peopleContact, peopleEmergencyContact, peopleImmigration, peopleProfile } from '../personal-data/schema';
import { peopleCivilIdentity, peoplePersonIdentifier } from '../persons/schema';
import { peopleQuotaEligibility, peopleSelfIdentification, peopleStatutoryDeclaration } from '../protected/schema';
import { identifiersToMove } from './domain/merge';
import { peopleMerge } from './schema';

/** The Identifiers in force of a Person, as the merge rules read them. */
export async function identifiersInForce(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select({
    id: peoplePersonIdentifier.id,
    scheme: peoplePersonIdentifier.scheme,
    issuingCountry: peoplePersonIdentifier.issuingCountry,
    value: peoplePersonIdentifier.value,
    unique: peoplePersonIdentifier.uniqueInOrganization,
  }).from(peoplePersonIdentifier)
    .where(and(eq(peoplePersonIdentifier.organizationId, ctx.organization.id), eq(peoplePersonIdentifier.personId, personId), isNull(peoplePersonIdentifier.correctedAt)));
  return rows;
}

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const of = ctx.organization.id;
  await ctx.tx.update(peopleRelationship).set({ personId: input.to }).where(and(eq(peopleRelationship.organizationId, of), eq(peopleRelationship.personId, input.from)));
  await ctx.tx.update(peopleClassificationReview).set({ personId: input.to })
    .where(and(eq(peopleClassificationReview.organizationId, of), eq(peopleClassificationReview.personId, input.from)));
  const moving = identifiersToMove(await identifiersInForce(ctx, input.to), await identifiersInForce(ctx, input.from));
  if (moving.length > 0) {
    await ctx.tx.update(peoplePersonIdentifier).set({ personId: input.to })
      .where(and(eq(peoplePersonIdentifier.organizationId, of), inArray(peoplePersonIdentifier.id, moving as Id[])));
  }
  await ctx.tx.update(peopleDependant).set({ personId: input.to }).where(and(eq(peopleDependant.organizationId, of), eq(peopleDependant.personId, input.from)));
  await ctx.tx.update(peopleDependant).set({ linkedPersonId: input.to }).where(and(eq(peopleDependant.organizationId, of), eq(peopleDependant.linkedPersonId, input.from)));
  await ctx.tx.update(peopleDependantDesignation).set({ personId: input.to })
    .where(and(eq(peopleDependantDesignation.organizationId, of), eq(peopleDependantDesignation.personId, input.from)));
  await ctx.tx.update(peopleVisibilityRestriction).set({ personId: input.to })
    .where(and(eq(peopleVisibilityRestriction.organizationId, of), eq(peopleVisibilityRestriction.personId, input.from)));
  await ctx.tx.update(peopleQuotaEligibility).set({ assessorPersonId: input.to })
    .where(and(eq(peopleQuotaEligibility.organizationId, of), eq(peopleQuotaEligibility.assessorPersonId, input.from)));
  await ctx.tx.update(peopleChangeRequest).set({ requesterPersonId: input.to })
    .where(and(eq(peopleChangeRequest.organizationId, of), eq(peopleChangeRequest.requesterPersonId, input.from)));
}

export const peopleMergeRepoint: MergeRepoint = {
  module: 'people',
  moves: [
    peopleRelationship.personId, peopleClassificationReview.personId, peoplePersonIdentifier.personId, peopleDependant.personId, peopleDependant.linkedPersonId,
    peopleDependantDesignation.personId, peopleVisibilityRestriction.personId, peopleQuotaEligibility.assessorPersonId, peopleChangeRequest.requesterPersonId,
  ],
  keeps: [
    peopleCivilIdentity.subjectId, peopleContact.subjectId, peopleAddress.personId, peopleEmergencyContact.personId, peopleImmigration.personId, peopleProfile.personId,
    peopleChangeRequest.personId, peopleStatutoryDeclaration.personId, peopleSelfIdentification.personId, peopleQuotaEligibility.personId,
    peopleMerge.survivorId, peopleMerge.absorbedId,
  ],
  repoint,
};
