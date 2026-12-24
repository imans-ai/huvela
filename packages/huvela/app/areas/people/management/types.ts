/**
 * The response types of the group's routes (`/api/huvela/ui/people/team`, `.../units/[unitId]/management`,
 * `.../appointments/*`), mirrored here because client code never imports `server/`. Pure helpers
 * for the screens sit beside them.
 */

export type ManagerSource = 'explicit' | 'unit_head' | 'inherited' | 'acting' | 'none';

export interface Named {
  readonly relationshipId: string;
  readonly personId: string | null;
  readonly name: string | null;
}

export interface PlacementLabels {
  readonly unit: { readonly id: string; readonly name: string | null } | null;
  readonly job: { readonly id: string; readonly title: string | null } | null;
}

export interface TeamReport extends PlacementLabels {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly initials: string | null;
  readonly source: ManagerSource;
  readonly since: string;
  readonly leavingOn: string | null;
  readonly coveredBy: Named | null;
  readonly covering: Named | null;
  /** A whole-day absence in progress today: dates only, never a reason. */
  readonly away: TeamAway | null;
}

export interface TeamAway {
  readonly from: string;
  /** The last day, or the expected one when `untilIsEstimate`; `null` when nobody knows. */
  readonly until: string | null;
  readonly untilIsEstimate: boolean;
}

export interface TeamViewer {
  readonly personId: string;
  readonly name: string | null;
  readonly initials: string | null;
}

export interface IncomingReport {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly startsOn: string;
}

export interface ActingPeriod {
  readonly appointmentId: string;
  readonly role: 'holding' | 'covered';
  readonly unit: { readonly id: string; readonly name: string | null } | null;
  readonly covered: Named | null;
  readonly holder: Named;
  readonly from: string;
  readonly until: string | null;
  readonly current: boolean;
}

export interface MyTeam {
  readonly on: string;
  readonly linked: boolean;
  /** The viewer at the centre of the page; `null` when not linked. */
  readonly viewer: TeamViewer | null;
  readonly reports: readonly TeamReport[];
  readonly incoming: readonly IncomingReport[];
  readonly acting: readonly ActingPeriod[];
}

/** One line of the team summary: a count another area contributes, and the page it opens. */
export interface TeamSummaryItem {
  readonly key: string;
  readonly labelKey: string;
  readonly count: number;
  readonly to: string;
}

export interface TeamSummary {
  readonly on: string;
  readonly items: readonly TeamSummaryItem[];
}

export interface TeamMember extends PlacementLabels {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly initials: string | null;
  readonly legalEntity: { readonly id: string; readonly name: string } | null;
  readonly start: string | null;
  readonly end: string | null;
  readonly state: string | null;
  readonly manager: { readonly current: Named | null; readonly source: ManagerSource; readonly substantive: Named | null };
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly hidden: readonly string[];
}

export interface AppointmentReview {
  readonly warnings: readonly { readonly code: string; readonly labelKey: string; readonly params?: Readonly<Record<string, string | number>> }[];
  readonly statutory: 'supported' | 'partial' | 'unsupported';
}

export interface Appointment {
  readonly id: string;
  readonly role: 'head' | 'acting';
  readonly unitId: string | null;
  readonly coveredRelationshipId: string | null;
  readonly relationshipId: string;
  readonly from: string;
  readonly until: string | null;
  readonly cancelled: boolean;
  readonly endReason: string | null;
  readonly review: AppointmentReview | null;
  readonly version: number;
}

export interface UnitAppointment extends Appointment {
  readonly holder: Named;
  readonly coveredPerson: Named | null;
  readonly current: boolean;
}

export interface UnitManagement {
  readonly unitId: string;
  readonly on: string;
  readonly head: Named | null;
  readonly acting: Named | null;
  readonly membersReportTo: { readonly manager: Named | null; readonly source: ManagerSource };
  readonly appointments: readonly UnitAppointment[];
  readonly members: readonly Named[] | null;
  readonly memberCount: number;
  readonly canManage: boolean;
}

export interface DiffManager {
  readonly relationshipId: string;
  readonly personId: string | null;
  readonly name: string | null;
  readonly source: ManagerSource;
}

export interface DiffEntry {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly before: DiffManager | null;
  readonly after: DiffManager | null;
}

/** Who gains and loses which manager on the change's date; changes outside the viewer's population are only counted. */
export interface AppointmentAccessDiff {
  readonly on: string;
  readonly changes: readonly DiffEntry[];
  readonly hidden: number;
}

export interface AppointmentPreview {
  readonly diff: AppointmentAccessDiff;
  readonly review: AppointmentReview | null;
}

export interface AppointmentResult {
  readonly appointment: Appointment;
  readonly diff: AppointmentAccessDiff;
  readonly review: AppointmentReview | null;
}

export type AppointmentAction = 'head' | 'acting' | 'end';

export interface HeadPayload {
  readonly unitId: string;
  readonly relationshipId: string;
  readonly from: string;
  readonly until: string | null;
}

export interface ActingPayload {
  readonly unitId: string | null;
  readonly coveredRelationshipId: string | null;
  readonly relationshipId: string;
  readonly from: string;
  readonly until: string;
}

export interface EndPayload {
  readonly appointmentId: string;
  readonly lastDay: string;
  readonly reason: string | null;
}

export type PreviewPayload
  = | ({ readonly action: 'head' } & HeadPayload)
    | ({ readonly action: 'acting' } & ActingPayload)
    | ({ readonly action: 'end' } & EndPayload);

export type ReportingMode = 'unit_head' | 'explicit';

export interface OrgSettings {
  readonly defaultReportingMode: ReportingMode;
  readonly positionManagement: boolean;
  readonly designRevision: number;
  readonly version: number;
}

/** The ids of the group's contributions. */
export const MANAGER_MISSING = 'management.manager_missing';
export const UNIT_PANEL = 'management.head';
export const REPORTING_SECTION = 'management.reporting';

/** The copy key of how a manager was found. */
export const sourceKey = (source: ManagerSource) => `huvela.people.management.sources.${source}`;
