/**
 * Processing Registry declarations of operation group `closing` of the `worktime` area: Time Sheets
 * with what each closed version froze, gate waivers and Carried Differences (`time`). The
 * statements are Documents, declared by the documents kernel. Basis: the legal obligation;
 * retention as the punches (`labour.records`); no automatic purge.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportSheets } from './privacy-handlers';
import { worktimeCarriedDifference, worktimeGateWaiver, worktimePeriodCalendar, worktimeTimeSheet } from './schema';

export const privacy = [
  {
    activity: 'worktime.closing',
    purposeKey: 'huvela.worktime.closing.purposes.closing',
    dataClasses: ['time', 'directory'],
    tables: [worktimePeriodCalendar, worktimeTimeSheet, worktimeGateWaiver, worktimeCarriedDifference],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportSheets,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
