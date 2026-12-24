/**
 * Operation group `management` of the `people` area, client side, re-exported by the area's client
 * entry (`app/areas/people/index.ts`). Never imports `server/`.
 *
 * - Page bodies: `MyTeamScreen` ("My team" as of today) and `TeamMemberScreen` (one report).
 * - Contributions: the unit page's management panel on `org` (`registerUnitPanel`: head, cover,
 *   appointments, members, and the appointment forms with their access diff); the Reporting section
 *   of People settings (the default reporting mode); the people list's "manager missing" worklist.
 * - `registerTeamBadge` / `teamBadges`: the slot where another group adds a badge per report.
 * - `TeamSummaryBlock` on "My team": the counts of the server's team summary sources; other
 *   areas' blocks come through the frame `registerTeamBlock` (`../frames`).
 * - Composables: `useMyTeam`, `useTeamMember`, `useUnitManagement`, and one per command.
 * - `AccessDiff`: the access diff an appointment returns, shown before it is confirmed: counts
 *   before and after with the people gained and lost, a `DiffPane` group per manager whose reports
 *   change, and the named list on request (counted in `./access-diff`).
 */
import { registerUnitPanel } from '../../org';
import { registerPeopleSettingsSection, registerPeopleWorklist } from '../frames';
import ReportingModeSection from './ReportingModeSection.vue';
import UnitManagementPanel from './UnitManagementPanel.vue';
import { MANAGER_MISSING, REPORTING_SECTION, UNIT_PANEL } from './types';

registerUnitPanel({ id: UNIT_PANEL, labelKey: 'huvela.people.management.unit.panel', order: 10, component: UnitManagementPanel });
registerPeopleSettingsSection({ id: REPORTING_SECTION, labelKey: 'huvela.people.management.settings.title', order: 30, component: ReportingModeSection });
registerPeopleWorklist({ id: MANAGER_MISSING, labelKey: 'huvela.people.management.list.manager_missing', order: 30 });

export { default as MyTeamScreen } from './MyTeamScreen.vue';
export { default as TeamMemberScreen } from './TeamMemberScreen.vue';
export { default as AppointmentForm } from './AppointmentForm.vue';
export { default as AccessDiff } from './AccessDiff.vue';
export { UnitManagementPanel, ReportingModeSection };
export { registerTeamBadge, teamBadges } from './badges';
export type { TeamBadge } from './badges';
export {
  useAppointActing, useAppointHead, useEndAppointment, useMyTeam, useOrgSettings, usePreviewAppointment, useSaveReportingMode, useTeamMember,
  useTeamSummary, useUnitManagement,
} from './queries';
export { MANAGER_MISSING as MANAGEMENT_MANAGER_MISSING, sourceKey } from './types';
export type {
  ActingPeriod, Appointment, AppointmentAccessDiff, AppointmentPreview, AppointmentResult, IncomingReport, ManagerSource, MyTeam, TeamMember, TeamReport,
  TeamSummary, TeamSummaryItem, UnitAppointment, UnitManagement,
} from './types';
