import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import type { Period, ReleasedCell } from '../../../kernel/analytics';
import { aggregateDecisions } from '../../../kernel/disclosure';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import { activeOnly } from '../../../kernel/privacy';
import { LocalDate } from '../../../kernel/time';
import { populationSpine, spine } from '../../people';
import { JOURNEYS_VIEW } from '../engine/kinds';
import { trialOn } from '../onboarding/ports';
import { DEPARTURE_FACTORS } from './domain/model';
import { EXIT_INTERVIEWS_READ } from './kinds';
import { journeysExitConversation as conversations, journeysOffboardingCase as cases } from './schema';

export const earlyExitAnalytics = defineQuery('journeys.earlyExitAnalytics', async (ctx, period: Period): Promise<readonly ReleasedCell[]> => {
  if (!await covers(ctx, { capability: JOURNEYS_VIEW, classes: ['employment'], scope: {} })) throw new HuvelaError('no_access');
  const population = await populationSpine.rows(ctx, { where: sql`true`, period, asKnownAt: null });
  const rows = await spine(ctx, { period, relationshipIds: [...new Set(population.filter(row => !row.restricted).map(row => row.relationshipId))] });
  const within90 = new Set<string>();
  const duringTrial = new Set<string>();
  let unknownTrial = false;
  for (const row of rows) {
    const end = row.ending;
    if (row.restricted || !end || end.chained || end.lastDay < period.from || end.lastDay > period.to) continue;
    if (LocalDate.daysBetween(row.relationshipStart, end.lastDay) < 90) within90.add(row.personId);
    const trial = await trialOn(ctx, { relationshipId: row.relationshipId, on: end.lastDay });
    if (trial === 'unknown') unknownTrial = true;
    else if (trial && end.lastDay <= trial.end) duringTrial.add(row.personId);
  }
  const groups = [{ key: 'within_90_days', members: [...within90] }, { key: 'during_trial', members: [...duringTrial] }];
  const hidden = aggregateDecisions({ minimum: { family: 5 }, cells: groups });
  return groups.map(({ key, members }) => {
    const reason = key === 'during_trial' && unknownTrial ? 'no_coverage' : hidden.get(key) ?? null;
    return { key, coordinates: { measure: key }, value: reason ? null : members.length, state: reason === 'no_coverage' ? 'unavailable' : reason ? 'suppressed' : 'value', reason };
  });
});

export const departureFactorAnalytics = defineQuery('journeys.departureFactorAnalytics', async (ctx, period: Period): Promise<readonly ReleasedCell[]> => {
  if (!await covers(ctx, { capability: EXIT_INTERVIEWS_READ, classes: ['employment'], scope: {} })) throw new HuvelaError('no_access');
  if (period.to !== LocalDate.endOfMonth(period.to) || period.from !== LocalDate.startOfMonth(LocalDate.addMonths(period.to, -11))) {
    throw new HuvelaError('unsupported', { i18nKey: 'huvela.journeys.analytics.departure_factors_rule' });
  }
  const previousFrom = LocalDate.addMonths(period.from, -1);
  const previousTo = LocalDate.addDays(LocalDate.startOfMonth(period.to), -1);
  const rows = await ctx.tx.select({ person: conversations.personId, held: conversations.heldOn, factors: conversations.departureFactors }).from(conversations)
    .innerJoin(cases, and(eq(cases.organizationId, conversations.organizationId), eq(cases.id, conversations.caseId)))
    .where(and(eq(conversations.organizationId, ctx.organization.id), eq(cases.disclosed, true), eq(conversations.state, 'held'),
      gte(conversations.heldOn, previousFrom), lte(conversations.heldOn, period.to),
      activeOnly(ctx, { activity: 'journeys.exit_conversations', person: conversations.personId, legalEntity: conversations.legalEntityId }),
    ));
  const groups = DEPARTURE_FACTORS.map(key => ({
    key,
    members: rows.filter(row => row.held && row.held >= period.from && row.factors.includes(key)).map(row => row.person),
    previous: rows.filter(row => row.held && row.held <= previousTo && row.factors.includes(key)).map(row => row.person),
  }));
  const hidden = aggregateDecisions({ minimum: { family: 5 }, cells: groups });
  // Multi-select factors overlap; there is no total or complementary breakdown to subtract.
  return groups.map(({ key, members }) => {
    const reason = hidden.get(key) ?? null;
    return { key, coordinates: { factor: key }, value: reason ? null : new Set(members).size, state: reason ? 'suppressed' : 'value', reason };
  });
});
