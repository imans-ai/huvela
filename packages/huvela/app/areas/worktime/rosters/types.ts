/**
 * The response shapes of the `rosters` group's routes and of Overtime Authorisations, mirrored on
 * the client (client code never imports `server/`).
 */

export type PlannedKind = 'work' | 'standby' | 'rest';
export type FindingSeverity = 'block' | 'warn' | 'info';
export type OvertimeState = 'requested' | 'approved' | 'rejected' | 'withdrawn';
export type OvertimeLens = 'me' | 'team' | 'time';

/** An ad-hoc segment in wall time, as `saveRoster` takes it. */
export interface AdHocSegment {
  kind: 'work' | 'break' | 'standby';
  from: string;
  fromNextDay?: boolean;
  to: string;
  toNextDay?: boolean;
  location?: 'remote' | 'on_premises' | null;
}

/** One shift of a draft, as a save sends it. */
export interface DraftShiftInput {
  relationshipId: string;
  date: string;
  kind: PlannedKind;
  templateId?: string | null;
  segments?: AdHocSegment[] | null;
  label?: string | null;
}

export interface RosterCell {
  date: string;
  kind: PlannedKind;
  templateId: string | null;
  code: string | null;
  label: string | null;
  startSecond: number | null;
  endSecond: number | null;
  segments: AdHocSegment[] | null;
}

export interface RosterMemberRow {
  relationshipId: string;
  personId: string;
  name: string | null;
  crewIds: string[];
  memberDates: string[];
  draft: RosterCell[];
  published: RosterCell[];
}

export interface RosterTemplate {
  id: string;
  code: string;
  name: string;
  startSecond: number;
  endSecond: number;
  contractualSeconds: number;
}

export interface RosterView {
  id: string;
  name: string;
  establishmentId: string;
  establishmentName: string | null;
  crews: { id: string; code: string; name: string }[];
  from: string;
  to: string;
  version: number;
  current: { id: string; number: number; publishedAt: string } | null;
  unpublished: boolean;
  days: string[];
  templates: RosterTemplate[];
  rows: RosterMemberRow[];
  hiddenMembers: number;
  canPublish: boolean;
}

export interface RosterSummary {
  id: string;
  name: string;
  establishmentId: string;
  crews: { id: string; name: string }[];
  from: string;
  to: string;
  currentNumber: number | null;
  publishedAt: string | null;
  unpublished: boolean;
  members: number;
}

export interface RosterChange {
  relationshipId: string;
  date: string;
  change: 'added' | 'changed' | 'removed';
  late: boolean;
}

export interface RosterFinding {
  code: string;
  severity: FindingSeverity;
  overridable: boolean;
  relationshipId: string | null;
  date: string | null;
  params: Record<string, string | number>;
}

export interface PublicationPreview {
  rosterId: string;
  number: number;
  changes: RosterChange[];
  findings: RosterFinding[];
  blocked: boolean;
  needsOverride: boolean;
}

export interface PublishResult {
  versionId: string;
  number: number;
  changes: RosterChange[];
  findings: RosterFinding[];
}

export interface RosterVersionSummary {
  id: string;
  number: number;
  publishedAt: string;
  publishedBy: string;
  changes: RosterChange[];
  findings: RosterFinding[];
  overrideReason: string | null;
}

export interface MyRosterDay {
  date: string;
  state: 'known' | 'unknown';
  kind: 'work' | 'rest' | 'holiday' | 'open';
  zone: string;
  segments: { kind: 'work' | 'break' | 'standby'; from: string; to: string }[];
  fromRoster: boolean;
  label: string | null;
  late: boolean;
}

export interface CrewRosterRow {
  relationshipId: string;
  name: string | null;
  self: boolean;
  cells: { date: string; code: string | null; kind: PlannedKind | null; unavailable: boolean }[];
}

export interface MyRosterRelationship {
  relationshipId: string;
  days: MyRosterDay[];
  crew: { id: string; name: string; rows: CrewRosterRow[] } | null;
}

export interface MyRosterView {
  from: string;
  to: string;
  relationships: MyRosterRelationship[];
}

export interface OvertimeView {
  id: string;
  relationshipId: string;
  personId: string;
  name: string | null;
  from: string;
  to: string;
  maxSeconds: number;
  reason: string;
  state: OvertimeState;
  approvalCaseId: string | null;
  createdAt: string;
  decidedAt: string | null;
  version: number;
}

export interface OvertimeInput {
  relationshipId: string;
  from: string;
  to: string;
  maxSeconds: number;
  reason: string;
}

export interface NewRosterInput {
  establishmentId: string;
  name: string;
  crewIds: string[];
  from: string;
  to: string;
  shifts: DraftShiftInput[];
}
