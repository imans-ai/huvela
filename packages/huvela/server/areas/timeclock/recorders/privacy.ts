import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { timeclockKioskStatement } from './schema';

/** Only the references used to find the worker's issued statement; Documents owns the evidence. */
export const privacy = [{
  activity: 'timeclock.kiosk_statements',
  purposeKey: 'huvela.timeclock.kiosk.statement_purpose',
  dataClasses: ['time'],
  tables: [timeclockKioskStatement],
  legalBasis: 'legal_obligation',
  retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
