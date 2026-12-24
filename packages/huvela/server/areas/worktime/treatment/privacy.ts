/**
 * Processing Registry declarations of operation group `treatment` of the `worktime` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `worktime.treatment`: Treatment Requests and their operations, Justifications and their
 *   evidence references, Declared Time and Contests (`time`). Basis: the
 *   legal obligation to record working time, and the contract. Retention: as the punches of the day
 *   (`labour.records`); no automatic purge, so no erase handler. A medical document is refused here.
 *
 * Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportTreatment } from './privacy-handlers';
import {
  worktimeContest, worktimeDeclaredTime, worktimeJustification, worktimeTreatmentOperation, worktimeTreatmentRequest,
} from './schema';

export const privacy = [
  {
    activity: 'worktime.treatment',
    purposeKey: 'huvela.worktime.treatment.purposes.treatment',
    dataClasses: ['time'],
    tables: [worktimeTreatmentRequest, worktimeTreatmentOperation, worktimeJustification, worktimeDeclaredTime, worktimeContest],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportTreatment,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
