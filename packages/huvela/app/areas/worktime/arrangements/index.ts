/**
 * Operation group `arrangements` of the `worktime` area, client side, re-exported by the area's
 * client entry (`app/areas/worktime/index.ts`). Never imports `server/`.
 *
 * - Contributions: the Movement-form step of the Working-time Arrangement (the
 *   `worktime.arrangement` fact group), which the hire's draft form renders, and the Person
 *   Record's "Time" tab.
 * - `SchedulesSettings`, the body of `/huvela/time/schedules` (Work Schedules, Shift Templates, Crews).
 * - Reads (`useWorkingTimeCatalogue`, `useScheduleChoices`, `useTimeTab`) and the helpers screens of
 *   other groups share (`hoursOf`, `wallTimeOf`, `wallLabel`).
 */
import { registerMovementStep, registerRecordTab } from '../../people';
import ArrangementStep from './ArrangementStep.vue';
import TimeTab from './TimeTab.vue';
import { ARRANGEMENT_STEP, TIME_TAB } from './types';

const KEY = 'huvela.worktime.arrangements';

registerMovementStep({ id: ARRANGEMENT_STEP, labelKey: `${KEY}.group`, order: 80, component: ArrangementStep });
registerRecordTab({ id: TIME_TAB, labelKey: `${KEY}.tab.title`, order: 55, component: TimeTab });

export { default as SchedulesSettings } from './SchedulesSettings.vue';
export { useScheduleChoices, useTimeTab, useWorkingTimeCatalogue } from './queries';
export { ARRANGEMENT_STEP, CONTROL_MODES, SCHEDULE_KINDS, TIME_TAB, hoursOf, wallLabel, wallTimeOf } from './types';
export type {
  ArrangementEntry, ArrangementProposal, ControlMode, CrewView, ExpectedDayView, ExpectedSegment, ScheduleKind, ScheduleView, ShiftTemplateView,
  TimeTabView, WorkingTimeCatalogue,
} from './types';
