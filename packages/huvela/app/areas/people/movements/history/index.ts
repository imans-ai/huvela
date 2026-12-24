/**
 * Operation group `movements/history` of the `people` area, client side, re-exported by the area's
 * client entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - The History tab of the Person Record (HR's view, with Corrections and cancelled Movements on a
 *   switch, and "Start a Movement" per current relationship), each relationship drawn as fact lanes
 *   (`HistoryLanes`) above its list.
 * - The Person Record's "as of" date: `RecordAsOf` (the header's scrubber with a tick per Movement,
 *   the banner and the facts on the day) and `AsOfTodayNote` (above a tab that does not follow the
 *   date); the History tab follows it.
 * - `CareerHistory`: the history for any source (`{ view: 'hr', personId }`, `{ view: 'team',
 *   relationshipId }` for a manager's report page, `{ view: 'self' }` for the person's own record),
 *   and `useCareerHistory`.
 */
import { registerRecordTab } from '../../frames';
import HistoryTab from './HistoryTab.vue';
import { HISTORY_TAB } from './types';

registerRecordTab({ id: HISTORY_TAB, labelKey: 'huvela.people.movements_history.tab', order: 40, component: HistoryTab, followsAsOf: true });

export { default as CareerHistory } from './CareerHistory.vue';
export { default as HistoryLanes } from './HistoryLanes.vue';
export { default as RecordAsOf } from './RecordAsOf.vue';
export { default as AsOfTodayNote } from './AsOfTodayNote.vue';
export { HistoryTab };
export { useCareerHistory } from './queries';
export { HISTORY_TAB as MOVEMENTS_HISTORY_TAB } from './types';
export type { Audience as HistoryAudience, CareerHistoryView, HistoryChapter, HistoryEntry, HistoryGroup, HistoryLane, HistoryPeriod, HistorySource } from './types';
