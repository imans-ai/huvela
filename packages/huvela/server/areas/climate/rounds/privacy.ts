/**
 * Processing Registry declarations of operation group `rounds` of the `climate` area.
 *
 * - `climate.participation`: who was in scope of each Round, the relationship their group values
 *   came from, whether they could be invited (and why not) and their Admission. Basis: legitimate
 *   interest (Brazil: after the balancing test the controller records, specialist item 4). Kept 24
 *   months after the Round closes. The export lists the Person's Rounds and how they were invited;
 *   the erase handler deletes their rows. Their answers cannot be exported, corrected or erased:
 *   an anonymous answer is stored with nothing that finds it (ADR 0130), and only the Release
 *   remains after close.
 * - `climate.round_design`: who scheduled each Round and saved each Series (the Host User id),
 *   and the public organizational contact details configured for Speak up.
 * - The Suggestion Box's frozen cohort is for reviewer separation, never an invitation list.
 *   Actual participation and sealed answers stay in the questionnaire kernel.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { climateRound, climateRoundAudience, climateSeries } from './schema';

async function exportParticipation(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select({
    roundId: climateRoundAudience.roundId,
    channel: climateRoundAudience.channel,
    reason: climateRoundAudience.reason,
    sharedReportingGroupId: climateRoundAudience.sharedReportingGroupId,
    opensAt: climateRound.opensAt,
    closesAt: climateRound.closesAt,
  }).from(climateRoundAudience)
    .innerJoin(climateRound, and(eq(climateRound.organizationId, climateRoundAudience.organizationId), eq(climateRound.id, climateRoundAudience.roundId)))
    .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.personId, personId), isNull(climateRound.suggestionMonth)));
  return { rounds: rows };
}

async function eraseParticipation(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(climateRoundAudience)
    .where(and(eq(climateRoundAudience.organizationId, ctx.organization.id), eq(climateRoundAudience.personId, personId)));
}

export const privacy = [
  {
    activity: 'climate.participation',
    purposeKey: 'huvela.climate.privacy.participation',
    dataClasses: ['employment'],
    tables: [climateRoundAudience],
    legalBasis: 'legitimate_interest',
    retention: 'climate.participation',
    export: exportParticipation,
    erase: eraseParticipation,
  },
  {
    activity: 'climate.round_design',
    purposeKey: 'huvela.climate.privacy.round_design',
    dataClasses: ['directory'],
    tables: [climateRound, climateSeries],
    legalBasis: 'legitimate_interest',
    retention: 'climate.survey_design',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
