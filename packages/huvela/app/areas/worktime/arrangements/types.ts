/**
 * The response and input shapes of the `arrangements` group's routes, mirrored on the client (client
 * code never imports server types, ADR 0010), and the pure helpers its screens share.
 */

export const SCHEDULE_KINDS = ['pattern', 'flexible', 'rostered', 'as_worked'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const CONTROL_MODES = ['punch', 'exception', 'exempt'] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

export const HOLIDAY_TREATMENTS = ['off', 'worked_as_normal', 'worked_as_holiday'] as const;
export type HolidayTreatment = (typeof HOLIDAY_TREATMENTS)[number];

export const SEGMENT_KINDS = ['work', 'break', 'standby'] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

export const BASIS_KINDS = ['acceptance', 'document', 'agreement_clause'] as const;
export type BasisKind = (typeof BASIS_KINDS)[number];

export interface WallTime {
  day: 0 | 1;
  time: string;
}

export type Segment
  = | { kind: 'work'; from: WallTime; to: WallTime }
    | { kind: 'break'; from: WallTime | null; to: WallTime | null; durationSeconds: number; paid: boolean; recording: 'punched' | 'pre_assigned' }
    | { kind: 'standby'; from: WallTime; to: WallTime; location: 'remote' | 'on_premises' };

export interface ShiftTemplateContent {
  segments: Segment[];
  attribution: 'start_date';
  punchWindow: { leadSeconds: number; lagSeconds: number };
  holidayTreatment: HolidayTreatment;
}

export type ScheduleContent
  = | { kind: 'pattern'; cycle: (string | null)[] }
    | { kind: 'flexible'; targets: number[]; coreWindow: { from: string; to: string } | null }
    | { kind: 'rostered' }
    | { kind: 'as_worked' };

export interface ScheduleDay {
  templateId: string | null;
  templateVersionId: string | null;
  templateName: string | null;
  outdated: boolean;
}

export interface ScheduleView {
  id: string;
  code: string;
  name: string;
  kind: ScheduleKind;
  legalEntityId: string | null;
  active: boolean;
  builtin: string | null;
  version: number;
  number: number;
  content: ScheduleContent | null;
  weeklySeconds: number | null;
  cycle: ScheduleDay[];
}

export interface ShiftTemplateView {
  id: string;
  code: string;
  name: string;
  active: boolean;
  version: number;
  number: number;
  content: ShiftTemplateContent | null;
  contractualSeconds: number;
}

export interface CrewView {
  id: string;
  establishmentId: string;
  establishmentName: string | null;
  code: string;
  name: string;
  anchorDate: string;
  activeFrom: string;
  activeUntil: string | null;
  rosterVisible: boolean;
  version: number;
}

export interface WorkingTimeCatalogue {
  schedules: ScheduleView[];
  templates: ShiftTemplateView[];
  crews: CrewView[];
}

export interface ScheduleChoices {
  schedules: { id: string; name: string; kind: ScheduleKind; weeklySeconds: number | null; builtin: boolean }[];
  crews: { id: string; name: string; establishmentId: string; anchorDate: string }[];
}

/** What the Movement step proposes for the `worktime.arrangement` fact group. */
export interface ArrangementProposal {
  scheduleId?: string | null;
  crewId?: string | null;
  anchorDate?: string | null;
  controlMode?: ControlMode;
  controlBasis?: { kind: BasisKind; ref: string; reasonCode: string | null; note: string | null } | null;
  timeZone?: string | null;
}

export interface ExpectedSegment {
  kind: 'work' | 'break' | 'standby';
  from: string;
  to: string;
  paid: boolean;
}

export interface ExpectedDayView {
  date: string;
  state: 'known' | 'unknown';
  reason: string | null;
  kind: 'work' | 'rest' | 'holiday' | 'open';
  controlMode: ControlMode | null;
  zone: string;
  segments: ExpectedSegment[];
  contractualSeconds: number;
  excusedSeconds: number;
  remainingSeconds: number;
  holiday: { name: string | null } | null;
  flexible: boolean;
}

export interface ArrangementEntry {
  rowId: string;
  from: string;
  to: string | null;
  scheduleId: string | null;
  scheduleName: string | null;
  /** `standard` for the standard schedule, whose name comes from copy. */
  scheduleBuiltin: string | null;
  scheduleKind: ScheduleKind | null;
  scheduleNumber: number | null;
  weeklySeconds: number | null;
  crewName: string | null;
  anchorDate: string | null;
  controlMode: ControlMode;
  controlBasisReason: string | null;
  hasControlBasis: boolean;
  hasRegimeBasis: boolean;
  timeZone: string | null;
  movementId: string | null;
}

export interface TimeTabRelationship {
  relationshipId: string;
  registrationNumber: string | null;
  current: ArrangementEntry | null;
  history: ArrangementEntry[];
  week: ExpectedDayView[];
  warnings: { code: string; severity: 'block' | 'warn' | 'info'; params: Record<string, string | number> }[];
}

export interface TimeTabView {
  personId: string;
  today: string;
  relationships: TimeTabRelationship[];
}

/** Seconds as hours and minutes ("8 h 48 min"), the way schedules are read. */
export function hoursOf(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—';
  const sign = seconds < 0 ? '−' : '';
  const total = Math.round(Math.abs(seconds) / 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${sign}${minutes} min`;
  return minutes === 0 ? `${sign}${hours} h` : `${sign}${hours} h ${String(minutes).padStart(2, '0')} min`;
}

/** An instant as the local wall time of a zone ("08:04"). */
export function wallTimeOf(instant: string, zone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(new Date(instant));
}

/** A wall time of a template as text ("22:00", "05:20 (+1)"). */
export function wallLabel(wall: WallTime | null): string {
  if (!wall) return '—';
  return `${wall.time.slice(0, 5)}${wall.day === 1 ? ' (+1)' : ''}`;
}

/** Seconds of a template's segment between two wall times. */
export function wallSpan(from: WallTime, to: WallTime): number {
  const seconds = (wall: WallTime) => {
    const [hours = 0, minutes = 0, rest = 0] = wall.time.split(':').map(Number);
    return wall.day * 86_400 + hours * 3600 + minutes * 60 + rest;
  };
  return seconds(to) - seconds(from);
}

/** The contractual seconds of a template: work, plus paid breaks between work, minus unpaid breaks placed nowhere (as the server counts them). */
export function contractualOf(content: ShiftTemplateContent): number {
  let total = content.segments.reduce((sum, segment) => (segment.kind === 'work' ? sum + wallSpan(segment.from, segment.to) : sum), 0);
  for (const segment of content.segments) {
    if (segment.kind !== 'break') continue;
    const fixed = segment.from !== null && segment.to !== null;
    if (fixed && segment.paid) total += segment.durationSeconds;
    if (!fixed && !segment.paid) total -= segment.durationSeconds;
  }
  return Math.max(0, total);
}

export const TIME_TAB = 'worktime-arrangements.time';
/** `<group>.<fact group code>`: the Movement form sends the step's value under `worktime.arrangement`. */
export const ARRANGEMENT_STEP = 'worktime-arrangements.worktime.arrangement';
