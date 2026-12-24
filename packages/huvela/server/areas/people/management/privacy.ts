/**
 * Processing Registry declarations of operation group `management` of the `people` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `people.management`: Unit Head and Acting Manager appointments and the derived record of who
 *   managed whom (ADR 0016), classes `employment` and `directory` (who appointed). Default basis:
 *   the contract (organising the work of the relationship); kept with the personnel record under
 *   the pack's labour-records rule (in Brazil a conservative five years plus the filing window;
 *   not legal advice). An acting
 *   appointment may also matter to pay (substitution), which keeps its own snapshot under its own
 *   rule.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseManagement, exportManagement } from './privacy-handlers';
import { peopleManagementAppointment, peopleReportingEdge } from './schema';

export const privacy = [
  {
    activity: 'people.management',
    purposeKey: 'huvela.people.management.privacy.management',
    dataClasses: ['employment', 'directory'],
    tables: [peopleManagementAppointment, peopleReportingEdge],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportManagement,
    erase: eraseManagement,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
