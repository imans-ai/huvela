import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { safetyHazardPay, safetyProfessional, safetyTechnicalDocument } from './schema';

export const privacy = [{
  activity: 'safety.technical_evidence', purposeKey: 'huvela.safety.register.technical_evidence',
  dataClasses: ['employment', 'directory'], legalBasis: 'legal_obligation', retention: 'occupational_health.exposure',
  tables: [safetyHazardPay, safetyProfessional, safetyTechnicalDocument],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
