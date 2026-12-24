/**
 * Processing Registry declarations of operation group `journeys` of the `climate` area. Spread into
 * the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { climateJourneyOccurrence } from './schema';

/** Under LGPD, the controller records its legitimate-interest balancing test. */
export const privacy = [{
  activity: 'climate.journey_participation',
  purposeKey: 'huvela.climate.journeys.privacy',
  dataClasses: ['employment'],
  tables: [climateJourneyOccurrence],
  legalBasis: 'legitimate_interest',
  retention: 'climate.participation',
  export: async (ctx: OperationContext, personId: Id) => ctx.tx.select({
    seriesId: climateJourneyOccurrence.seriesId, milestone: climateJourneyOccurrence.milestone,
    dueOn: climateJourneyOccurrence.dueOn, state: climateJourneyOccurrence.state,
  }).from(climateJourneyOccurrence).where(and(
    eq(climateJourneyOccurrence.organizationId, ctx.organization.id), eq(climateJourneyOccurrence.personId, personId),
  )),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
