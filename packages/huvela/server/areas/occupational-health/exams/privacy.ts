/**
 * Processing Registry declarations of operation group `exams` of the `occupational-health` area.
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { appointment, exam, exemption, examException, intervalOverride } from './schema';

export const privacy = [{
  activity: 'occupational-health.exams', purposeKey: 'huvela.occupational_health.nav.exams',
  dataClasses: ['health_occupational'], legalBasis: 'legal_obligation', retention: 'occupational_health.exams',
  tables: [exam, appointment, intervalOverride, exemption, examException],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
