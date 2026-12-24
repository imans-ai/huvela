/**
 * Processing Registry declarations of operation group `plans` of the `climate` area. Spread into
 * the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { climatePlanFinding } from './schema';

export const privacy = [{
  activity: 'climate.action_plans',
  purposeKey: 'huvela.climatePlans.privacy',
  dataClasses: ['directory'],
  tables: [climatePlanFinding],
  legalBasis: 'legitimate_interest',
  retention: 'climate.action_plans',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
