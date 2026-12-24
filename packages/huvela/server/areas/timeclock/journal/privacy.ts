/**
 * Processing Registry declarations of operation group `journal` of the `timeclock` area. Spread
 * into the area's `privacy.ts`.
 *
 * - `timeclock.punches`: the Recorder Journal's punches and their receipts (`time`). Default basis:
 *   the legal obligation to record working time; the contract where no statutory duty exists.
 *   Retention: the pack's `labour.records` (Brazil: the later of five years after the punch and two
 *   years after the end of the relationship, pending validation). No erase handler: a punch is never
 *   proposed for disposal automatically, and the disposal path turns a row into a tombstone that
 *   keeps its sequence and hashes.
 *
 * Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportPunches } from './privacy-handlers';
import { timeclockJournal } from './schema';

export const privacy = [
  {
    activity: 'timeclock.punches',
    purposeKey: 'huvela.timeclock.journal.purposes.punches',
    dataClasses: ['time'],
    tables: [timeclockJournal],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportPunches,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
