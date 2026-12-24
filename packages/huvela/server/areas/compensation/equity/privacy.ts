/**
 * Processing Registry declarations of operation group `equity` of the `compensation` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import { compensationEquityCohortAssessment, compensationEquityPlanFinding, compensationEquityQuestionnaireAnswer, compensationEquityReportCycle, compensationPayInformationRequest } from './schema';

export const privacy = [{
  activity: 'compensation.equity',
  purposeKey: 'huvela.compensation.equity.reporting',
  dataClasses: ['directory', 'employment', 'compensation', 'compensation_planning'],
  tables: [compensationEquityQuestionnaireAnswer, compensationEquityReportCycle, compensationEquityPlanFinding, compensationEquityCohortAssessment, compensationPayInformationRequest],
  legalBasis: 'legal_obligation',
  retention: 'compensation.equity',
}] as const satisfies readonly ProcessingDeclaration[];
