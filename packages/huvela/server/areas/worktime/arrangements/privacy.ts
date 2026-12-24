/**
 * Processing Registry declarations of operation group `arrangements` of the `worktime` area: the
 * Working-time Arrangement of each relationship, class `employment`, kept with the personnel record
 * under the pack's labour-records minimum. Work Schedules, Shift Templates and Crews hold no
 * personal data. Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { worktimeArrangement } from './schema';

export const privacy = [
  {
    activity: 'worktime.arrangements',
    purposeKey: 'huvela.worktime.arrangements.privacy.arrangements',
    dataClasses: ['employment', 'directory'],
    tables: [worktimeArrangement],
    legalBasis: 'contract',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
