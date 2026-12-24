/**
 * Processing Registry declarations of operation group `committee` of the `safety` area. Spread into
 * the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { safetyCandidacy, safetyCommitteeMeeting, safetyCommitteeMember, safetyElection } from './schema';

export const privacy = [{ activity: 'safety.committee', purposeKey: 'huvela.safety.nav.committee', dataClasses: ['employment'],
  legalBasis: 'legal_obligation', retention: 'safety.committee', tables: [safetyCandidacy, safetyCommitteeMeeting, safetyCommitteeMember, safetyElection],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
