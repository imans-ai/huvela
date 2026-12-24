import { z } from 'zod';
import { type CommandOptions, type Context, defineCommand, defineQuery } from '../../../kernel/http';
import { refused } from '../access';
import { proposeExitRisk, recordExitRisk, talentCard } from '../judgements/risks';
import { day, id, nominationInput, planInput, poolInput, reviewInput, riskInput } from '../model';
import { confirmNomination, nominate, proposeSuccessor, successorInput, withdrawNomination } from '../nominations/nominations';
import { decideMembership, membershipScreenInput, pools, proposeMembership, savePool } from '../pools/pools';
import { closeReview, planReview, reviews } from '../reviews/reviews';
import { declarePlan, overview, plan, plans, proposePlan, retirePlan } from './plans';
import { declineProposal, pendingProposal, plannerProposals } from './proposals';

export const plannerScreenInput = z.discriminatedUnion('view', [
  z.object({ view: z.literal('overview') }), z.object({ view: z.literal('plans') }),
  z.object({ view: z.literal('plan'), planId: id, date: day.optional() }), z.object({ view: z.literal('pools') }),
  z.object({ view: z.literal('reviews') }), z.object({ view: z.literal('person'), personId: id }),
  z.object({ view: z.literal('intake') }),
]);

export const plannerScreen = defineQuery('succession.plannerScreen', async (ctx, input: z.output<typeof plannerScreenInput>) => {
  switch (input.view) {
    case 'overview': return overview(ctx, {});
    case 'plans': return plans(ctx, {});
    case 'plan': return plan(ctx, input);
    case 'pools': return pools(ctx, {});
    case 'reviews': return reviews(ctx, {});
    case 'person': return talentCard(ctx, input);
    case 'intake': return plannerProposals(ctx, {});
  }
});

const nomination = z.object({ nominationId: id });
const proposalDecision = z.object({ proposalId: id, decision: z.enum(['accept', 'decline']), planId: id.optional(), poolId: id.optional() });
export const resolveProposal = defineCommand('succession.resolveProposal', async (ctx, raw: z.input<typeof proposalDecision>) => {
  const input = proposalDecision.parse(raw);
  const row = await pendingProposal(ctx, input.proposalId);
  if (input.decision === 'decline') return declineProposal(ctx, row);
  const proposalId = row.id;
  const submission = row.submission;
  switch (submission.kind) {
    case 'plan':
      await declarePlan(ctx, { ...submission.input, proposalId });
      break;
    case 'exit_risk':
      await recordExitRisk(ctx, { ...submission.input, proposalId });
      break;
    case 'successor':
      if (!input.planId) throw refused('proposal_plan_required');
      await nominate(ctx, { ...submission.input, planId: input.planId, proposalId });
      break;
    case 'membership': {
      if (!input.poolId) throw refused('proposal_pool_required');
      const member = await proposeMembership(ctx, { ...submission.input, poolId: input.poolId });
      await decideMembership(ctx, { membershipId: member.id, accept: true, proposalId });
      break;
    }
  }
  return { id: row.id, version: row.version + 1 };
});

export const manageScreenInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('resolveProposal'), input: proposalDecision }),
  z.object({ action: z.literal('declare'), input: planInput }),
  z.object({ action: z.literal('retire'), input: z.object({ planId: id }) }),
  z.object({ action: z.literal('nominate'), input: nominationInput }),
  z.object({ action: z.literal('confirm'), input: nomination.extend({ soleAuthority: z.boolean().optional() }) }),
  z.object({ action: z.literal('withdraw'), input: nomination }),
  z.object({ action: z.literal('pool'), input: poolInput }),
  z.object({ action: z.literal('membership'), input: membershipScreenInput.extend({ poolId: id }) }),
  z.object({ action: z.literal('decideMembership'), input: z.object({ membershipId: id, accept: z.boolean(), proposalId: id.optional() }) }),
  z.object({ action: z.literal('exitRisk'), input: riskInput }),
  z.object({ action: z.literal('review'), input: reviewInput }),
  z.object({ action: z.literal('closeReview'), input: z.object({ reviewId: id, discussedRelationshipIds: z.array(id).max(50).optional() }) }),
]);

export const manageScreen = Object.assign(function dispatch(ctx: Context, request: z.output<typeof manageScreenInput>, options?: CommandOptions) {
  switch (request.action) {
    case 'resolveProposal': return resolveProposal(ctx, request.input, options);
    case 'declare': return declarePlan(ctx, request.input, options);
    case 'retire': return retirePlan(ctx, request.input, options);
    case 'nominate': return nominate(ctx, request.input, options);
    case 'confirm': return confirmNomination(ctx, request.input, options);
    case 'withdraw': return withdrawNomination(ctx, request.input, options);
    case 'pool': return savePool(ctx, request.input, options);
    case 'membership': return proposeMembership(ctx, request.input, options);
    case 'decideMembership': return decideMembership(ctx, request.input, options);
    case 'exitRisk': return recordExitRisk(ctx, request.input, options);
    case 'review': return planReview(ctx, request.input, options);
    case 'closeReview': return closeReview(ctx, request.input, options);
  }
}, { kind: 'command' as const, operation: 'succession.manageScreen' });

export const proposeScreenInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('declare'), input: planInput.omit({ proposalId: true }) }),
  z.object({ action: z.literal('nominate'), input: successorInput }),
  z.object({ action: z.literal('exitRisk'), input: riskInput.omit({ proposalId: true, reviewId: true }) }),
  z.object({ action: z.literal('membership'), input: membershipScreenInput.omit({ poolId: true, reviewId: true }) }),
]);

export const proposeScreen = Object.assign(function dispatch(ctx: Context, request: z.output<typeof proposeScreenInput>, options?: CommandOptions) {
  switch (request.action) {
    case 'declare': return proposePlan(ctx, request.input, options);
    case 'nominate': return proposeSuccessor(ctx, request.input, options);
    case 'exitRisk': return proposeExitRisk(ctx, request.input, options);
    case 'membership': return proposeMembership(ctx, request.input, options);
  }
}, { kind: 'command' as const, operation: 'succession.proposeScreen' });
