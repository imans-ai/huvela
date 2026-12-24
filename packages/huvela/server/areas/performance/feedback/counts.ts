/**
 * What HR sees of Feedback: counts, never content. `counts(ctx, { from, to })` counts the items
 * received and given in a period by the people a Grant with `huvela.performance.view` covers, and
 * how many people received and gave; every count is withheld (`null`) while fewer than five people
 * make it up, so that nobody is singled out. Withdrawn items are not counted. The "received none"
 * count of the analytics Metric is the `analytics` kernel's, over the population it knows.
 */
import { and, count, countDistinct, eq, gte, lt, ne } from 'drizzle-orm';
import { population } from '../../../kernel/access';
import { defineQuery } from '../../../kernel/http';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { PERFORMANCE_VIEW } from '../templates/common';
import { refuse, requirePermission } from './common';
import { performanceFeedback } from './schema';

/** The fewest people a count may describe. */
export const COUNT_MINIMUM = 5;

export interface FeedbackCounts {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly minimum: number;
  /** Items received by people covered, and how many of them received one; `null` below the minimum. */
  readonly received: { readonly items: number | null; readonly people: number | null };
  /** Items given by people covered, and how many of them gave one; `null` below the minimum. */
  readonly given: { readonly items: number | null; readonly people: number | null };
}

const withheld = (items: number, people: number) => (people < COUNT_MINIMUM ? { items: null, people: null } : { items, people });

/** The Feedback counts of a period for the people the viewer's Grants cover. */
export const counts = defineQuery('performance.feedbackCounts', async (ctx, input: { from: LocalDate; to: LocalDate }): Promise<FeedbackCounts> => {
  requirePermission(ctx, PERFORMANCE_VIEW);
  if (LocalDate.isAfter(input.from, input.to)) throw refuse('invalid_input', 'period_invalid', ['to']);
  const period = and(
    eq(performanceFeedback.organizationId, ctx.organization.id),
    ne(performanceFeedback.state, 'withdrawn'),
    gte(performanceFeedback.sentAt, Instant.startOfDay(input.from, TimeZone.utc)),
    lt(performanceFeedback.sentAt, Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)),
  );
  const receivedBy = await population(ctx, {
    capability: PERFORMANCE_VIEW,
    subject: { person: performanceFeedback.recipientPersonId, relationship: performanceFeedback.recipientRelationshipId, legalEntity: performanceFeedback.legalEntityId },
  });
  const givenBy = await population(ctx, { capability: PERFORMANCE_VIEW, subject: { person: performanceFeedback.authorPersonId } });
  const [received] = await ctx.tx.select({ items: count(), people: countDistinct(performanceFeedback.recipientPersonId) }).from(performanceFeedback)
    .where(and(period, receivedBy));
  const [given] = await ctx.tx.select({ items: count(), people: countDistinct(performanceFeedback.authorPersonId) }).from(performanceFeedback)
    .where(and(period, givenBy));
  return {
    from: input.from,
    to: input.to,
    minimum: COUNT_MINIMUM,
    received: withheld(Number(received?.items ?? 0), Number(received?.people ?? 0)),
    given: withheld(Number(given?.items ?? 0), Number(given?.people ?? 0)),
  };
});
