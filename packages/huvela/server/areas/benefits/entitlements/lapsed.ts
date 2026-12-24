import { z } from 'zod';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { resolveRuleParameter } from '../../../kernel/rules';
import { LocalDate } from '../../../kernel/time';
import { decideLapsedRule, lapsedRuleReviews, type LapsedClauseView } from '../../pay';
import { benefitValueParameters } from '../plans/ports';
import { MANAGE, VIEW, requirePermission } from '../shared';

type ValueParameter = typeof benefitValueParameters[keyof typeof benefitValueParameters];
const parameters = Object.values(benefitValueParameters).map(parameter => parameter.key);

export const benefitLapseDecision = z.strictObject({
  legalEntityId: Id.schema, clauseId: Id.schema,
  decision: z.enum(['continue_as_policy', 'stop_from', 'provisional_pending_successor']),
  from: LocalDate.schema.nullish(), reviewOn: LocalDate.schema.nullish(), note: z.string().trim().max(500).nullish(),
});

export const benefitLapseReviews = defineQuery('benefits.lapseReviews', (ctx, input: { legalEntityId?: Id }) => {
  requirePermission(ctx, VIEW);
  return lapsedRuleReviews(ctx, { ...input, parameters });
});

export const decideBenefitLapse = defineCommand('benefits.decideLapse', (ctx, input: z.infer<typeof benefitLapseDecision>) => {
  requirePermission(ctx, MANAGE);
  return decideLapsedRule(ctx, benefitLapseDecision.parse(input), parameters);
});

export const lapsesFor = (ctx: OperationContext, legalEntityId: Id, on: LocalDate) => lapsedRuleReviews(ctx, { legalEntityId, on, parameters });

/** Only the relationship's own last confirmed winner may survive provisionally. */
export async function provisionalValue(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; parameter: ValueParameter;
  reviews: readonly LapsedClauseView[]; }) {
  const possible = input.reviews.filter(item => item.parameterKey === input.parameter.key && item.lapsedOn <= input.date);
  const newest = possible.at(-1);
  if (!newest) return null;
  const previous = await resolveRuleParameter(ctx, { parameter: input.parameter, relationshipId: input.relationshipId, date: LocalDate.addDays(newest.lapsedOn, -1) });
  if (previous.status !== 'resolved' || previous.winner?.source !== 'collective_agreement') return null;
  const review = possible.find(item => item.lapsedOn === newest.lapsedOn && item.clauseId === previous.winner?.origin.recordId);
  if (!review) return null;
  const decision = review.decision;
  if (decision?.decision === 'stop_from' && decision.from && decision.from <= input.date) return { state: 'stopped' as const };
  return { state: 'provisional' as const, previous, clauseId: review.clauseId,
    reviewOn: decision?.reviewOn ?? null, requiresReview: decision?.decision !== 'provisional_pending_successor' || !decision.reviewOn || decision.reviewOn <= input.date };
}
