/**
 * Processing Registry declarations of operation group `psychosocial` of the `safety` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { conclusionTable } from './schema';

// Only the responsible professional's work registration is personal. The inventory history
// keeps it as technical evidence (NR-1, 1.5.7.3.3.1; compliance-br/sst-saude-e-seguranca.md §3.1).
export const privacy = [{
  activity: 'safety.psychosocial_signatory', purposeKey: 'huvela.safety.psychosocial.signatory',
  dataClasses: ['directory', 'employment'], legalBasis: 'legal_obligation', retention: 'occupational_health.exposure', tables: [conclusionTable],
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
