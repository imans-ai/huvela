/**
 * Processing Registry declarations of operation group `handoff` of the `worktime` area (the
 * hand-off carries durations and rates, never money, so it is `time`): Time Quantities handed to
 * payroll and the hand-off revisions, acceptances and export log that name who issued, accepted and
 * exported them. Basis: the legal obligation; retention as the punches.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportQuantities } from './privacy-handlers';
import { worktimeExportProfile, worktimeHandoff, worktimeHandoffAcceptance, worktimeHandoffExport, worktimeTimeQuantity } from './schema';

export const privacy = [
  {
    activity: 'worktime.handoff',
    purposeKey: 'huvela.worktime.handoff.purposes.handoff',
    dataClasses: ['time', 'directory'],
    tables: [worktimeTimeQuantity, worktimeHandoff, worktimeHandoffAcceptance, worktimeHandoffExport, worktimeExportProfile],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportQuantities,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
