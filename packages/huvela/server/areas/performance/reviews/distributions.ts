import { and, count, countDistinct, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { readWithAccess } from '../../../kernel/access';
import { belowMinimum } from '../../../kernel/disclosure';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { findCycle } from '../cycles/cycles';
import { performanceReview } from '../cycles/schema';
import { performanceFeedback } from '../feedback/schema';
import { PERFORMANCE_VIEW, refuse, requirePermission, reviewKind } from '../templates/common';
import { performanceResultVersion, performanceReviewRater } from './schema';

const MINIMUM = 5;

export type DistributionScope = { kind: 'organization' } | { kind: 'legal_entity' | 'unit'; id: Id };

export interface Distributions {
  readonly minimum: number;
  readonly finalBands: readonly { readonly band: string; readonly reviews: number }[] | null;
  readonly participation: { readonly eligible: number; readonly participated: number } | null;
  readonly feedback: { readonly received: number | null; readonly given: number | null };
}

/** Fixed organizational cuts over the granted review population, with no protected dimensions. */
export const distributions = defineQuery('performance.distributions', async (ctx, input: { cycleId: Id; scope: DistributionScope }): Promise<Distributions> => {
  requirePermission(ctx, PERFORMANCE_VIEW);
  if (!['organization', 'legal_entity', 'unit'].includes(input.scope.kind)) throw refuse('invalid_input', 'distribution_scope_invalid');
  const cycle = await findCycle(ctx, input.cycleId);
  const scope = input.scope.kind === 'legal_entity'
    ? eq(performanceReview.legalEntityId, input.scope.id)
    : input.scope.kind === 'unit' ? eq(performanceReview.unitId, input.scope.id) : undefined;
  const rows = await readWithAccess(ctx, {
    capability: PERFORMANCE_VIEW, subjectKind: reviewKind,
    subject: { record: performanceReview.id, person: performanceReview.personId, relationship: performanceReview.relationshipId, legalEntity: performanceReview.legalEntityId },
    tables: [performanceReview], fields: { row: ['performance', 'employment'] },
    query: async ({ where, select }) => (await ctx.tx.select({ row: performanceReview, ...select }).from(performanceReview)
      .where(and(where, scope, eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.cycleId, cycle.id), ne(performanceReview.state, 'cancelled'))))
      .map(entry => ({ id: entry.row.id, ...entry })),
  });
  const visible = rows.flatMap(({ row, allowedBy }) => row && allowedBy.rule === 'grant' ? [row] : []);
  const people = new Set(visible.map(row => row.personId));
  const withheld: Distributions = { minimum: MINIMUM, finalBands: null, participation: null, feedback: { received: null, given: null } };
  if (belowMinimum(people.size, MINIMUM)) return withheld;
  const reviews = new Map(visible.map(row => [row.id, row.personId]));
  const versions = visible.flatMap(row => row.state === 'released' && row.resultVersionId ? [row.resultVersionId] : []);
  const bands = new Map<string, { reviews: number; people: Set<Id> }>();
  if (versions.length > 0) {
    const released = await ctx.tx.select({ reviewId: performanceResultVersion.reviewId, band: performanceResultVersion.finalCode }).from(performanceResultVersion)
      .where(and(eq(performanceResultVersion.organizationId, ctx.organization.id), inArray(performanceResultVersion.id, versions)));
    for (const { reviewId, band } of released) {
      const person = reviews.get(reviewId);
      if (!person || !band) continue;
      const cell = bands.get(band) ?? { reviews: 0, people: new Set<Id>() };
      cell.reviews += 1;
      cell.people.add(person);
      bands.set(band, cell);
    }
  }
  const submissions = await ctx.tx.select({ reviewId: performanceReviewRater.reviewId }).from(performanceReviewRater)
    .where(and(eq(performanceReviewRater.organizationId, ctx.organization.id), inArray(performanceReviewRater.reviewId, [...reviews.keys()]),
      inArray(performanceReviewRater.relation, ['self', 'manager']), eq(performanceReviewRater.state, 'submitted')));
  const participated = new Set(submissions.map(({ reviewId }) => reviews.get(reviewId)!)).size;
  const thin = (count: number) => count > 0 && belowMinimum(count, MINIMUM);
  const feedbackPeriod = and(eq(performanceFeedback.organizationId, ctx.organization.id), ne(performanceFeedback.state, 'withdrawn'),
    gte(performanceFeedback.sentAt, Instant.startOfDay(cycle.periodFrom, cycle.timeZone)),
    lt(performanceFeedback.sentAt, Instant.startOfDay(LocalDate.addDays(cycle.periodTo, 1), cycle.timeZone)));
  const [received] = await ctx.tx.select({ items: count(), people: countDistinct(performanceFeedback.recipientPersonId) }).from(performanceFeedback)
    .where(and(feedbackPeriod, inArray(performanceFeedback.recipientRelationshipId, visible.map(row => row.relationshipId))));
  const [given] = await ctx.tx.select({ items: count(), people: countDistinct(performanceFeedback.authorPersonId) }).from(performanceFeedback)
    .where(and(feedbackPeriod, inArray(performanceFeedback.authorPersonId, [...people])));
  return {
    minimum: MINIMUM,
    finalBands: [...bands.values()].some(cell => thin(cell.people.size))
      ? null
      : [...bands].sort(([a], [b]) => a.localeCompare(b)).map(([band, cell]) => ({ band, reviews: cell.reviews })),
    participation: thin(participated) || thin(people.size - participated) ? null : { eligible: people.size, participated },
    feedback: {
      received: received && !belowMinimum(received.people, MINIMUM) ? received.items : null,
      given: given && !belowMinimum(given.people, MINIMUM) ? given.items : null,
    },
  };
});
