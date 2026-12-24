/**
 * Processing Registry declarations of operation group `custody` of the `occupational-health` area.
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { ohealthAccidentAttestation, ohealthCustody } from './schema';

export const privacy = [
  { activity: 'occupational-health.custody', purposeKey: 'huvela.occupational_health.custody.title', dataClasses: ['directory'], legalBasis: 'legal_obligation', retention: 'occupational_health.exams', tables: [ohealthCustody] },
  { activity: 'occupational-health.accident_attestation', purposeKey: 'huvela.occupational_health.attestation.title', dataClasses: ['health_clinical'], legalBasis: 'legal_obligation', retention: 'safety.occurrences', tables: [ohealthAccidentAttestation] },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
