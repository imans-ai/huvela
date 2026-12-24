/**
 * Processing Registry declarations of operation group `rosters` of the `worktime` area ("Processing
 * Registry and retention": "Arrangements, Crews, rosters"): drafts, Roster Versions and Planned
 * Shifts, class `time`, kept with the personnel record under the pack's labour-records minimum (a
 * version is what an Expected Day and a Day Result pinned). Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { worktimePlannedShift, worktimeRoster, worktimeRosterVersion } from './schema';

export const privacy = [
  {
    activity: 'worktime.rosters',
    purposeKey: 'huvela.worktime.rosters.privacy.rosters',
    dataClasses: ['time'],
    tables: [worktimeRoster, worktimeRosterVersion, worktimePlannedShift],
    legalBasis: 'contract',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
