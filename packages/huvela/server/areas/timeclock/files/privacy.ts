/**
 * Processing Registry declarations of operation group `files` of the `timeclock` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `timeclock.recorder_files`: the raw files of external Recorders as received, their imports, the
 *   enrolments that say which relationship a worker identifier on a clock is, and the attributions
 *   of imported marks (`time`). Default basis: the legal obligation to record working time.
 *   Retention: the pack's `labour.records`, as the punches they carry. No erase handler: like the
 *   journal, nothing here is proposed for disposal automatically. An access request exports the
 *   Person's enrolments and attributed marks, never a file or a mark nobody attributed to them.
 *
 * Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportAttributions } from './privacy-handlers';
import { timeclockFileImport, timeclockProgramRegistration, timeclockPunchAttribution, timeclockRecorderEnrolment, timeclockSourceFile } from './schema';

export const privacy = [
  {
    activity: 'timeclock.recorder_files',
    purposeKey: 'huvela.timeclock.files.purposes.recorder_files',
    dataClasses: ['time'],
    tables: [timeclockSourceFile, timeclockFileImport, timeclockRecorderEnrolment, timeclockPunchAttribution, timeclockProgramRegistration],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportAttributions,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
