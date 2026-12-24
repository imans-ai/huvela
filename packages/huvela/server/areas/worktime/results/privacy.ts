/**
 * Processing Registry declarations of operation group `results` of the `worktime` area: Day and
 * Period Results and Finding Acknowledgements, class `time` (and `directory` for who acknowledged),
 * kept as the punches they come from under the pack's labour-records minimum, and Overtime
 * Authorisations, class `time` (and `directory` for who asked), kept as the results they explain.
 * Dirty marks hold no personal data. Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { worktimeDayResult, worktimeFindingAck, worktimeImportedPeriodResult, worktimeOvertimeAuthorisation, worktimePeriodResult } from './schema';

export const privacy = [
  {
    activity: 'worktime.results',
    purposeKey: 'huvela.worktime.results.privacy.results',
    dataClasses: ['time', 'directory'],
    tables: [worktimeDayResult, worktimePeriodResult, worktimeImportedPeriodResult, worktimeFindingAck],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
  },
  {
    activity: 'worktime.overtime_authorisations',
    purposeKey: 'huvela.worktime.results.privacy.overtime_authorisations',
    dataClasses: ['time', 'directory'],
    tables: [worktimeOvertimeAuthorisation],
    legalBasis: 'contract',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
