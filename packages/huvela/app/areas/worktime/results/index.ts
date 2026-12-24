/**
 * Operation group `results` of the `worktime` area, client side, re-exported by the area's client
 * entry. Never imports `server/`.
 *
 * - Contribution: the punch page's "today" section (`TodaySection`, through `timeclock`'s frame).
 * - Components: `DayTimeline` (one day: its bar, marks, slices, quantities and findings; shared by
 *   the three lenses), `DayBar` (the day over its 24 hours), `AttentionList` (days that need
 *   attention, with one-tap acknowledgement and "no absence"), `StatementPanel` (the provisional
 *   statement of a calendar month).
 * - Reads: `useDay`, `useMyAttention`, `useTeamBoard`, `useTeamAttention`, `useExceptions`,
 *   `useStatement`; the command `useAcknowledge`.
 */
import { registerMyTimeSection } from '../../timeclock';
import TodaySection from './TodaySection.vue';

registerMyTimeSection({ id: 'results.today', order: 30, component: TodaySection, hidesPunch: true });

export { default as AttentionList } from './AttentionList.vue';
export { default as DayBar } from './DayBar.vue';
export { default as DayTimeline } from './DayTimeline.vue';
export { default as StatementPanel } from './StatementPanel.vue';
export { useAcknowledge, useDay, useExceptions, useMyAttention, useStatement, useTeamAttention, useTeamBoard } from './queries';
export type { AcknowledgeInput, Lens } from './queries';
export { NO_ABSENCE_FINDING, PERIOD_QUANTITIES, SHOWN_QUANTITIES, dayBar, hourTicks, openFindings, severityColor, severityIcon, shiftMonth } from './types';
export type { AttentionRow, BarPart, BarTick, BoardRow, DayView, FindingView, Presence, Severity, StatementView, TeamBoardView } from './types';
export { registerAttendanceGapClassification } from './gap-classification';
