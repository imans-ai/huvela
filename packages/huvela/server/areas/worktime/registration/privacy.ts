/**
 * Processing Registry declarations of operation group `registration` of the `worktime` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { worktimeStatutoryFile } from './schema';

export const privacy = [{
  activity: 'worktime.statutory_files',
  purposeKey: 'huvela.timeclock.inspection.title',
  dataClasses: ['time', 'directory', 'personal_identity'],
  tables: [worktimeStatutoryFile],
  legalBasis: 'legal_obligation',
  retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
