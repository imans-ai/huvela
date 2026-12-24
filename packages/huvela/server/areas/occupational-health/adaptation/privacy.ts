/**
 * Processing Registry declarations of operation group `adaptation` of the `occupational-health`
 * area. Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { accommodation, adaptationPlan, adaptationReview, expectedReturn, workRestriction } from './schema';

export const privacy = [{
  activity: 'occupational-health.adaptation', purposeKey: 'huvela.occupational_health.nav.adaptation',
  dataClasses: ['employment', 'health_occupational'], legalBasis: 'legal_obligation', retention: 'occupational_health.exams',
  tables: [workRestriction, adaptationPlan, accommodation, adaptationReview, expectedReturn],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
