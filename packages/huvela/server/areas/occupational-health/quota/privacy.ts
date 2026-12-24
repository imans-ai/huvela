/**
 * Processing Registry declarations of operation group `quota` of the `occupational-health` area.
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { quotaAssessment } from './schema';

export const privacy = [{
  activity: 'occupational-health.quota_assessment', purposeKey: 'huvela.occupational_health.nav.quota',
  dataClasses: ['health_clinical'], legalBasis: 'legal_obligation', retention: 'occupational_health.exams', tables: [quotaAssessment],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
