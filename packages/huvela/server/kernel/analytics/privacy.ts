import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { analyticsQueryLog, analyticsResult } from './schema';

/** Actors are Host User or machine ids. No contributor identifiers are persisted. */
export const privacy = [
  { activity: 'analytics.results', purposeKey: 'huvela.analytics.privacy.results', dataClasses: ['directory'], tables: [analyticsResult], legalBasis: 'legitimate_interest', retention: 'analytics.results' },
  { activity: 'analytics.query_log', purposeKey: 'huvela.analytics.privacy.query_log', dataClasses: ['directory'], tables: [analyticsQueryLog], legalBasis: 'legitimate_interest', retention: 'analytics.query_log' },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
