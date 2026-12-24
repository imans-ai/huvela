/**
 * A sample entity for the Involvement Rule tests (ADR 0174): a test-only review of a Person, with
 * fields of `directory`, `performance`, `development`, `talent` and `compensation_planning`, a
 * table of dated memberships (who takes part in which review, in which role), and an entry point
 * written the way an area writes one: an Involvement Rule over the memberships, reads through
 * `readWithAccess` and `population`, and a route the shared matrix runs.
 */
import { and, eq, sql } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import type { PermissionCode } from '@imans/app-kit';
import { classified, idColumn, localDateColumn, tenantTable } from '../../../server/db/schema/columns';
import { authorize, population, readWithAccess, registerCapability, registerInvolvementRule } from '../../../server/kernel/access';
import { recordAuditEvent } from '../../../server/kernel/audit';
import { HuvelaError } from '../../../server/kernel/errors';
import { type OperationContext, defineHuvelaRoute, defineCommand, defineQuery } from '../../../server/kernel/http';
import { Id, newId } from '../../../server/kernel/ids';
import type { LocalDate } from '../../../server/kernel/time';
import { testSubjectKind } from '../../support';

export const accessSampleReview = tenantTable('access_sample_review', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  title: classified(text('title').notNull(), 'directory'),
  rating: classified(text('rating'), 'performance'),
  growth: classified(text('growth'), 'development'),
  potential: classified(text('potential'), 'talent'),
  proposal: classified(text('proposal'), 'compensation_planning'),
});

export const accessSampleReviewMember = tenantTable('access_sample_review_member', {
  reviewId: idColumn('review_id').notNull(),
  personId: idColumn('person_id').notNull(),
  role: text('role').notNull(),
  validFrom: localDateColumn('valid_from').notNull(),
  validTo: localDateColumn('valid_to'),
});

/** The sample module's codes: read by participants, read by the subject and their manager, read only through a Grant. */
export const PARTICIPANT_VIEW = 'huvela.sample_review.view';
export const OWN_VIEW = 'huvela.sample_review.own';
export const HR_VIEW = 'huvela.sample_review.manage';
export const PARTICIPANTS_RULE = 'sample.review_participants';

/** The classes of each role, fixed in code as an area fixes them. */
export const ROLES = {
  observer: ['directory'],
  reviewer: ['directory', 'performance'],
  calibrator: ['directory', 'performance', 'talent'],
} as const;

/**
 * Registers the sample's capabilities and its Involvement Rule, as its composition file would.
 * Returns the unregistration.
 */
export function registerSample(): () => void {
  const undo = [
    registerCapability(PARTICIPANT_VIEW, { owner: 'sample', self: 'none', manager: 'none' }),
    registerCapability(OWN_VIEW, { owner: 'sample', self: 'read', manager: 'read', release: { self: ['performance'], manager: ['development'] } }),
    registerCapability(HR_VIEW, { owner: 'sample', self: 'none', manager: 'none' }),
  ];
  undo.push(registerInvolvementRule({
    id: PARTICIPANTS_RULE,
    subjectKind: testSubjectKind,
    roles: ROLES,
    capabilities: [PARTICIPANT_VIEW],
    members: (ctx, actorPersonId) => sql`select ${accessSampleReviewMember.reviewId}, ${accessSampleReviewMember.role}, ${accessSampleReviewMember.validFrom}, ${accessSampleReviewMember.validTo}
      from ${accessSampleReviewMember}
      where ${accessSampleReviewMember.organizationId} = ${ctx.organization.id} and ${accessSampleReviewMember.personId} = ${actorPersonId}`,
  }));
  return () => {
    for (const item of undo.reverse()) item();
  };
}

export interface ReviewInput {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly title: string;
  readonly rating?: string | null;
  readonly growth?: string | null;
  readonly potential?: string | null;
  readonly proposal?: string | null;
}

export const createReview = defineCommand('sample.createReview', async (ctx, input: ReviewInput) => {
  await authorize(ctx, {
    capability: 'huvela.people.manage',
    subject: { personId: input.personId, relationshipId: input.relationshipId, legalEntityId: input.legalEntityId },
    classes: ['directory'],
  });
  const id = newId();
  await ctx.tx.insert(accessSampleReview).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    relationshipId: input.relationshipId,
    legalEntityId: input.legalEntityId,
    title: input.title,
    rating: input.rating ?? null,
    growth: input.growth ?? null,
    potential: input.potential ?? null,
    proposal: input.proposal ?? null,
  });
  await recordAuditEvent(ctx, { action: 'sample.review.created', subject: { kind: testSubjectKind, id } });
  return { id };
});

/** Makes a Person take part in a review, in a role, over `[from, until)`. */
export const addMember = defineCommand('sample.addReviewMember', async (ctx, input: { reviewId: Id; personId: Id; role: string; from: LocalDate; until: LocalDate | null }) => {
  const id = newId();
  await ctx.tx.insert(accessSampleReviewMember).values({
    id,
    organizationId: ctx.organization.id,
    reviewId: input.reviewId,
    personId: input.personId,
    role: input.role,
    validFrom: input.from,
    validTo: input.until,
  });
  await recordAuditEvent(ctx, { action: 'sample.review.member_added', subject: { kind: testSubjectKind, id: input.reviewId } });
  return { id };
});

const subject = {
  person: accessSampleReview.personId,
  relationship: accessSampleReview.relationshipId,
  legalEntity: accessSampleReview.legalEntityId,
  record: accessSampleReview.id,
};

function read(ctx: OperationContext, input: { capability: PermissionCode; id?: Id; purpose?: 'read' | 'export' }) {
  return readWithAccess(ctx, {
    capability: input.capability,
    subjectKind: testSubjectKind,
    subject,
    tables: accessSampleReview,
    purpose: input.purpose,
    query: ({ where, select }) => ctx.tx.select({
      id: accessSampleReview.id,
      personId: accessSampleReview.personId,
      title: accessSampleReview.title,
      rating: accessSampleReview.rating,
      growth: accessSampleReview.growth,
      potential: accessSampleReview.potential,
      proposal: accessSampleReview.proposal,
      ...select,
    }).from(accessSampleReview).where(and(
      eq(accessSampleReview.organizationId, ctx.organization.id),
      input.id ? eq(accessSampleReview.id, input.id) : undefined,
      where,
    )).orderBy(accessSampleReview.title),
  });
}

export const listReviews = defineQuery('sample.reviews', async (ctx, input: { capability: PermissionCode; purpose?: 'read' | 'export' }) => read(ctx, input));

export const countReviews = defineQuery('sample.countReviews', async (ctx, input: { capability: PermissionCode }) => {
  const where = await population(ctx, { capability: input.capability, subjectKind: testSubjectKind, subject });
  const [row] = await ctx.tx.select({ count: sql<number>`count(*)::int` }).from(accessSampleReview)
    .where(and(eq(accessSampleReview.organizationId, ctx.organization.id), where));
  return row?.count ?? 0;
});

export const getReview = defineQuery('sample.review', async (ctx, input: { id: Id }) => {
  const [row] = await read(ctx, { capability: PARTICIPANT_VIEW, id: input.id });
  if (!row) throw new HuvelaError('not_found');
  return row;
});

export const getReviewRoute = defineHuvelaRoute({ permission: PARTICIPANT_VIEW, input: z.object({ id: Id.schema }), operation: getReview });
