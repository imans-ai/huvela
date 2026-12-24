/**
 * Processing Registry declarations of operation group `types` of the `time-off` area. Spread into
 * the area's `privacy.ts`.
 *
 * Absence Types refer to no person. The only personal datum is the Host User id each version row
 * of the attributes Timeline keeps as who recorded it, classified `directory` by the timeline
 * kernel and kept as long as the row, for the history of the settings; no export or erase handler
 * by Person id, because no Person is named.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { timeOffAbsenceTypeVersion } from './schema';

export const privacy = [
  {
    activity: 'time-off.absence_type_history',
    purposeKey: 'huvela.time_off.types.privacy.history',
    dataClasses: ['directory'],
    tables: [timeOffAbsenceTypeVersion],
    legalBasis: 'legitimate_interest',
    retention: 'time-off.settings_history',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
