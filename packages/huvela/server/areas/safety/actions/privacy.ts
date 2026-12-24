/**
 * Processing Registry declarations of operation group `actions` of the `safety` area. Spread into
 * the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { safetyAction, safetyInspection } from './schema';

export const privacy = [
  { activity: 'safety.actions', purposeKey: 'huvela.safety.nav.actions', dataClasses: ['employment'], legalBasis: 'legal_obligation', retention: 'safety.occurrences', tables: [safetyAction, safetyInspection] },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
