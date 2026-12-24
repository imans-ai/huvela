/**
 * Processing Registry declarations of operation group `responses` of the `obligations` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { obligationsExternalFiling, obligationsRejectionDecision, obligationsResponse } from './schema';

export const privacy = [{
  activity: 'obligations.responses',
  purposeKey: 'huvela.obligations.filing_flow.notice_only',
  dataClasses: ['employment', 'directory'],
  tables: [obligationsResponse, obligationsRejectionDecision, obligationsExternalFiling],
  legalBasis: 'legal_obligation',
  retention: 'obligations.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
