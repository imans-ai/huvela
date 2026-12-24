/**
 * Processing Registry declarations of operation group `judgements` of the `succession` area. Spread
 * into the area's `privacy.ts`.
 */
import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { scope } from '../access';
import { successionExitRisk as risk } from './schema';

// The activity needs a documented balancing test before release.
export const privacy = [{
  activity: 'succession.exit_risk', purposeKey: 'huvela.succession.privacy.risk', dataClasses: ['talent'], tables: [risk],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
  export: (ctx, personId) => ctx.tx.select({ level: risk.level, impact: risk.impact, reasons: risk.reasons,
    recordedOn: risk.recordedOn, reviewBy: risk.reviewBy }).from(risk).where(and(scope(ctx, risk), eq(risk.personId, personId))),
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
