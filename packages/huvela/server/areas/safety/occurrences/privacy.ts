/**
 * Processing Registry declarations of operation group `occurrences` of the `safety` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { safetyAccidentFinding, safetyAccidentReport, safetyCause, safetyInvestigation, safetyOccurrence, safetyOccurrenceReporter, safetyReferredText, safetyReportabilityDecision, safetyReportDelivery } from './schema';

export const privacy = [
  { activity: 'safety.occurrences', purposeKey: 'huvela.safety.nav.occurrences', dataClasses: ['employment', 'health_occupational'], legalBasis: 'legal_obligation', retention: 'safety.occurrences', tables: [safetyOccurrence, safetyInvestigation, safetyCause, safetyReferredText] },
  { activity: 'safety.reporter_identity', purposeKey: 'huvela.safety.nav.report', dataClasses: ['employment'], legalBasis: 'legitimate_interest', retention: 'safety.reporter_identity', tables: [safetyOccurrenceReporter] },
  { activity: 'safety.accident_reports', purposeKey: 'huvela.safety.accident_reports.title', dataClasses: ['employment', 'health_occupational'], legalBasis: 'legal_obligation', retention: 'safety.occurrences', tables: [safetyAccidentFinding, safetyAccidentReport, safetyReportabilityDecision, safetyReportDelivery] },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
