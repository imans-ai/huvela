/**
 * Operation group `absences` of the `time-off` area, client side, re-exported by the area's client
 * entry (`app/areas/time-off/index.ts`). Never imports `server/`; the types in `./types` mirror the
 * routes under `/api/huvela/ui/time-off/`.
 *
 * - Contribution: the "Time off" tab of the Person Record.
 * - Reads: `useAbsences(filters)`, `usePersonAbsences(personId)`, `useAbsence(id)`.
 * - Changes: `useRecordAbsence`, `usePreviewAbsence`, `useAbsenceAction(id, action)`.
 * - Components: `AbsenceTable` (a list of absences at any width), `AbsenceForm` (record, with the
 *   preview of a retroactive write) and `AbsenceActionForm` (change, return, interrupt, correct,
 *   cancel).
 */
import { registerRecordTab } from '../../people';
import AbsencesTab from './AbsencesTab.vue';
import { TIME_OFF_TAB } from './types';

registerRecordTab({ id: TIME_OFF_TAB, labelKey: 'huvela.time_off.absences.tab.title', order: 50, component: AbsencesTab });

export { default as AbsenceActionForm } from './AbsenceActionForm.vue';
export { default as AbsenceForm } from './AbsenceForm.vue';
export { default as AbsenceTable } from './AbsenceTable.vue';
export { AbsencesTab };
export { useAbsence, useAbsenceAction, useAbsences, usePersonAbsences, usePreviewAbsence, useRecordAbsence } from './queries';
export type { AbsenceListFilters } from './queries';
export { STATE_COLORS, TIME_OFF_TAB as TIME_OFF_RECORD_TAB, categoryOf, localToday, typeOf } from './types';
export type {
  AbsenceAction, AbsenceDetail, AbsenceListView, AbsencePreview, AbsenceResult, AbsenceRow, AbsenceState, DayPart, LockTouch, RelationshipChoice, SegmentView, Treatment,
} from './types';
export * from './termination';
export * from './handoffs';
