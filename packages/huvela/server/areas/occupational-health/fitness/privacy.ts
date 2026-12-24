/**
 * Processing Registry declarations of operation group `fitness` of the `occupational-health` area.
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { determination } from './schema';

export const privacy = [{
  activity: 'occupational-health.fitness', purposeKey: 'huvela.occupational_health.nav.determinations',
  dataClasses: ['health_occupational'], legalBasis: 'legal_obligation', retention: 'occupational_health.exams', tables: [determination],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
