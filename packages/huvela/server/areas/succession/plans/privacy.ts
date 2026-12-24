/**
 * Processing Registry declarations of operation group `plans` of the `succession` area. Spread into
 * the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { successionPlan, successionProposal } from './schema';

export const privacy = [{ activity: 'succession.planning', purposeKey: 'huvela.succession.privacy.planning', dataClasses: ['talent'],
  tables: [successionPlan, successionProposal], legalBasis: 'legitimate_interest', retention: 'labour.records' }] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
