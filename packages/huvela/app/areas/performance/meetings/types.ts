/**
 * The wire types of the `meetings` routes (`/api/huvela/ui/performance/one-on-ones`, `/meetings`,
 * `/cadence-health`), mirroring the server's views. Client code imports no server code.
 */
export const SERIES_KINDS = ['manager_report', 'skip_level', 'peer', 'mentor'] as const;
export type SeriesKind = (typeof SERIES_KINDS)[number];

export const CADENCES = ['weekly', 'biweekly', 'monthly', 'none'] as const;
export type Cadence = (typeof CADENCES)[number];

export type SeriesState = 'proposed' | 'active' | 'ended';
export type EndReason = 'reporting_line_changed' | 'ended_by_participant' | 'declined' | 'mentoring_closed';
export type MeetingState = 'planned' | 'held' | 'skipped' | 'cancelled';
export type ActionItemState = 'open' | 'done' | 'cancelled';
export type CadenceHealth = 'healthy' | 'stale' | 'not_started';
export type SeriesRole = 'participant' | 'former_participant' | 'observer';
export type AgendaReferenceKind = 'goal' | 'feedback' | 'review' | 'development_action';

export interface SeriesPerson {
  readonly personId: string;
  readonly displayName: string;
  readonly hasAccount: boolean;
}

export interface NamedPerson {
  readonly personId: string;
  readonly displayName: string;
}

export interface MeetingDate {
  readonly id: string;
  readonly version: number;
  readonly on: string;
  readonly time: string | null;
  readonly timeZone: string | null;
  readonly state: MeetingState;
  readonly recordedByManager: boolean;
}

export interface ActionItemView {
  readonly id: string;
  readonly version: number;
  readonly text: string;
  readonly owner: NamedPerson;
  readonly dueOn: string | null;
  readonly state: ActionItemState;
  readonly carried: boolean;
}

export interface HealthView {
  readonly health: CadenceHealth;
  readonly daysSinceHeld: number | null;
  readonly lastHeldOn: string | null;
  readonly nextOn: string | null;
}

export interface SeriesSummary {
  readonly id: string;
  readonly version: number;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly state: SeriesState;
  readonly endReason: EndReason | null;
  readonly startedOn: string;
  readonly endedOn: string | null;
  readonly role: SeriesRole;
  readonly initiator: boolean;
  readonly counterpart: SeriesPerson;
  readonly nextMeeting: MeetingDate | null;
  readonly lastHeldOn: string | null;
  readonly openActionItems: number | null;
  readonly awaitingMyAcceptance: boolean;
}

export interface SharedMeeting {
  readonly id: string;
  readonly on: string;
  readonly state: MeetingState;
  readonly agenda: readonly string[];
  readonly sharedNotes: string | null;
}

export interface HandoverView {
  readonly body: string;
  readonly writtenAt: string;
  readonly author: NamedPerson;
}

export interface SeriesView {
  readonly id: string;
  readonly version: number;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly state: SeriesState;
  readonly endReason: EndReason | null;
  readonly startedOn: string;
  readonly endedOn: string | null;
  readonly role: SeriesRole;
  readonly initiator: boolean;
  readonly participants: { readonly a: SeriesPerson; readonly b: SeriesPerson };
  readonly health: HealthView;
  readonly meetings: readonly MeetingDate[];
  readonly actionItems: readonly ActionItemView[] | null;
  readonly handoverNote: HandoverView | null;
  readonly canWriteHandover: boolean;
  readonly predecessor: { readonly id: string; readonly sharedHistory: readonly SharedMeeting[] | null } | null;
  readonly successorId: string | null;
  readonly sharing: { readonly sharedWithId: string | null; readonly targets: readonly { readonly seriesId: string; readonly manager: SeriesPerson }[] } | null;
}

export interface AgendaItemView {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
  readonly mine: boolean;
  readonly addedBy: NamedPerson;
  readonly reference: { readonly kind: AgendaReferenceKind; readonly id: string; readonly label: string | null; readonly href: string | null } | null;
}

export interface GoalsBrief {
  readonly items: readonly { readonly ref: string; readonly title: string; readonly status: string; readonly attainment: number | null }[];
}

export interface MeetingView extends MeetingDate {
  readonly seriesId: string;
  readonly role: SeriesRole;
  readonly agenda: readonly AgendaItemView[] | null;
  readonly sharedNotes: string | null;
  readonly authorNote: { readonly body: string; readonly version: number } | null;
  readonly canWriteAuthorNote: boolean;
  readonly openActionItems: readonly ActionItemView[] | null;
  readonly goalsBrief: GoalsBrief | null;
}

export interface CadenceRow {
  readonly seriesId: string;
  readonly kind: SeriesKind;
  readonly cadence: Cadence;
  readonly state: SeriesState;
  readonly startedOn: string;
  readonly personA: NamedPerson;
  readonly personB: NamedPerson;
  readonly health: HealthView;
}

export interface SeriesChanged {
  readonly id: string;
  readonly state: SeriesState;
  readonly version: number;
}

export interface MeetingChanged {
  readonly id: string;
  readonly seriesId: string;
  readonly state: MeetingState;
  readonly version: number;
}
