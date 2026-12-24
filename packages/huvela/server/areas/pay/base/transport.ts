import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { Money } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import type { TransportShare } from './ports';
import { basePaySegments } from './reads';
import { statutoryFor } from './statutory';

/** Internal valuation for an authorised Benefits population. No salary leaves Pay. */
export const transportShare = defineQuery('pay.transportShare', async (ctx, input: {
  relationshipId: Id;
  cost: { amount: string; currency: string };
  period: { from: LocalDate; to: LocalDate };
}): Promise<TransportShare> => {
  const { relationshipId, cost, period } = input;
  const from = LocalDate.parse(period.from);
  const to = LocalDate.parse(period.to);
  const review = { verdict: 'needs_review' } as const;
  if (from !== LocalDate.startOfMonth(from) || to !== LocalDate.endOfMonth(from)) return review;
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: from });
  if (!facts || facts.start > from || (facts.end !== null && facts.end < to)) return review;
  const segments = (await basePaySegments(ctx, { relationshipIds: [relationshipId], from, to })).get(relationshipId);
  const segment = segments?.[0];
  if (segments?.length !== 1 || !segment || segment.from !== from || segment.to !== to || segment.payUnit !== 'monthly'
    || segment.amount === null || segment.currency !== cost.currency) return review;
  const entity = await getLegalEntity(ctx, { id: facts.legalEntityId });
  return statutoryFor(entity.country, from).port.transportShare?.(Money.parse(segment.amount, cost.currency), Money.parse(cost.amount, cost.currency)) ?? review;
});
