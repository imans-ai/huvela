/**
 * The Expected Day: what a relationship is expected to work on one Operational Day, resolved on
 * demand in layers and never materialised ahead. Pure: the caller reads the Arrangement, the
 * schedule and template versions, the published Planned Shift, the holiday and the excused
 * intervals, and this file layers them.
 *
 * 1. The published Planned Shift for the date (rosters), else the schedule's pattern.
 * 2. The holiday calendar and the template's holiday treatment.
 * 3. Excused intervals from time off (the `worktime.absences` port).
 *
 * `unknown` covers a missing Arrangement, a rostered person without a published roster, an
 * unavailable absence source and a calendar past its pack's coverage; it is never treated as zero.
 * Elapsed time is always the difference of instants: templates hold wall time, turned into instants
 * in the zone of the date (a daylight-saving gap moves forward, an overlap takes the earlier offset).
 */
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate, type LocalTime, type TimeZone } from '../../../../kernel/time';
import {
  type BreakRecording, type HolidayTreatment, type ScheduleContent, type Segment, type ShiftTemplateContent, type StandbyLocation, type WallTime,
  cycleIndex, templateSeconds,
} from './schedules';

export const CONTROL_MODES = ['punch', 'exception', 'exempt'] as const;
export type ControlMode = (typeof CONTROL_MODES)[number];

/** `work`: time is expected; `rest`: a rest day; `holiday`: a holiday; `open`: no expectation (as worked, exempt). */
export const EXPECTED_KINDS = ['work', 'rest', 'holiday', 'open'] as const;
export type ExpectedKind = (typeof EXPECTED_KINDS)[number];

export const UNKNOWN_REASONS = ['no_arrangement', 'roster_unpublished', 'absences_unavailable', 'calendar_stale', 'schedule_missing', 'not_tracked'] as const;
export type UnknownReason = (typeof UNKNOWN_REASONS)[number];

/** One expected segment, in instants. */
export interface ExpectedSegment {
  readonly kind: 'work' | 'break' | 'standby';
  readonly from: Instant;
  readonly to: Instant;
  readonly paid: boolean;
  readonly recording: BreakRecording | null;
  readonly location: StandbyLocation | null;
}

/** A break the template places nowhere: only its duration is expected inside the work. */
export interface FloatingBreak {
  readonly durationSeconds: number;
  readonly paid: boolean;
  readonly recording: BreakRecording;
}

/** What time off says about one relationship and date (its `awayOn`, through the port). */
export interface AbsenceInterval {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  /** The whole Operational Day, or the instants of a part of it. */
  readonly wholeDay: boolean;
  readonly from: Instant | null;
  readonly to: Instant | null;
  readonly paid: boolean;
  /** Whether the absence counts as worked time (some statutory leaves). */
  readonly countsAsWorked: boolean;
  /** Time off's reason class (`sick_leave`, `vacation`, `bank_compensation`...). */
  readonly reasonClass: string;
  /** Time off's record, for the manifest and the statement. */
  readonly sourceRef: string;
  readonly provisional: boolean;
}

/** What the absence source answered for a set of relationships and dates. */
export type AbsenceAnswer
  = | { readonly state: 'known'; readonly intervals: readonly AbsenceInterval[] }
    | { readonly state: 'unavailable' }
    | { readonly state: 'no_source' };

export interface Excused {
  readonly from: Instant;
  readonly to: Instant;
  readonly wholeDay: boolean;
  readonly paid: boolean;
  readonly countsAsWorked: boolean;
  readonly reasonClass: string;
  readonly sourceRef: string;
  /** Time off has not settled it yet (a requested or unconfirmed Absence): it does not settle a day without marks. */
  readonly provisional: boolean;
  readonly seconds: number;
}

/** Where a layer of the answer came from, for the manifest and for "why is this expected". */
export interface ExpectedProvenance {
  readonly layer: 'arrangement' | 'schedule' | 'template' | 'roster' | 'calendar' | 'absences';
  readonly ref: string | null;
  readonly note: string | null;
}

/** A Planned Shift of a published Roster Version, as the rosters group supplies it. */
export interface PlannedShift {
  readonly rosterVersionId: Id;
  readonly kind: 'work' | 'standby' | 'rest';
  readonly templateVersionId: Id | null;
  /** The template's content, or ad-hoc segments in its shape. */
  readonly template: ShiftTemplateContent | null;
  readonly label: string | null;
}

export interface ExpectedDay {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly state: 'known' | 'unknown';
  readonly reason: UnknownReason | null;
  readonly kind: ExpectedKind;
  readonly controlMode: ControlMode | null;
  readonly zone: TimeZone;
  readonly segments: readonly ExpectedSegment[];
  readonly floatingBreaks: readonly FloatingBreak[];
  /** The instants marks are attributed to this day within; `null` when nothing is expected. */
  readonly punchWindow: { readonly from: Instant; readonly to: Instant } | null;
  /** The flexible schedule's core window, in instants. */
  readonly coreWindow: { readonly from: Instant; readonly to: Instant } | null;
  readonly contractualSeconds: number;
  readonly excused: readonly Excused[];
  readonly excusedSeconds: number;
  readonly remainingSeconds: number;
  readonly holiday: { readonly name: string | null; readonly treatment: HolidayTreatment | null } | null;
  /** Whether work is still expected on the holiday (`worked_as_holiday`). */
  readonly holidayWorkExpected: boolean;
  readonly flexible: boolean;
  readonly provenance: readonly ExpectedProvenance[];
  readonly pins: ExpectedPins;
}

/** What the Day Result pins of the expectation it used. */
export interface ExpectedPins {
  readonly arrangementRowId: Id | null;
  readonly scheduleVersionId: Id | null;
  readonly templateVersionId: Id | null;
  readonly rosterVersionId: Id | null;
  readonly calendarVersions: readonly string[];
  readonly absenceRefs: readonly string[];
}

/** The Arrangement as the Expected Day reads it. */
export interface ArrangementView {
  readonly rowId: Id;
  readonly scheduleVersionId: Id;
  readonly controlMode: ControlMode;
}

export interface ExpectedInput {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly zone: TimeZone;
  /** `null`: no Arrangement on the date; `not_tracked`: the relationship's traits do not track time. */
  readonly arrangement: ArrangementView | null | 'not_tracked';
  readonly schedule: { readonly versionId: Id; readonly content: ScheduleContent } | null;
  readonly templates: ReadonlyMap<Id, ShiftTemplateContent>;
  /** The cycle's day 0: the Crew's anchor, else the Arrangement's own. */
  readonly anchor: LocalDate | null;
  /** The published Planned Shift, `null` when there is none. */
  readonly planned: PlannedShift | null;
  /** The holiday on the date, `null` when there is none, `stale` when the calendar is past its coverage. */
  readonly holiday: { readonly name: string | null } | null | 'stale';
  readonly calendarVersions: readonly string[];
  readonly absences: AbsenceAnswer;
}

const toInstant = (date: LocalDate, wall: WallTime, zone: TimeZone): Instant =>
  Instant.fromLocal(LocalDate.addDays(date, wall.day), wall.time, zone, 'compatible');

const seconds = (from: Instant, to: Instant): number => Math.max(0, Instant.durationBetween(from, to).toSeconds());

function overlap(a: { from: Instant; to: Instant }, b: { from: Instant; to: Instant }): number {
  const from = Instant.isAfter(a.from, b.from) ? a.from : b.from;
  const to = Instant.isBefore(a.to, b.to) ? a.to : b.to;
  return Instant.isBefore(from, to) ? seconds(from, to) : 0;
}

function segmentsOf(template: ShiftTemplateContent, date: LocalDate, zone: TimeZone): { segments: ExpectedSegment[]; floating: FloatingBreak[] } {
  const segments: ExpectedSegment[] = [];
  const floating: FloatingBreak[] = [];
  for (const segment of template.segments as readonly Segment[]) {
    if (segment.kind === 'break' && (segment.from === null || segment.to === null)) {
      floating.push({ durationSeconds: segment.durationSeconds, paid: segment.paid, recording: segment.recording });
      continue;
    }
    const from = toInstant(date, (segment as { from: WallTime }).from, zone);
    const to = toInstant(date, (segment as { to: WallTime }).to, zone);
    segments.push({
      kind: segment.kind,
      from,
      to,
      paid: segment.kind === 'break' ? segment.paid : segment.kind === 'work',
      recording: segment.kind === 'break' ? segment.recording : null,
      location: segment.kind === 'standby' ? segment.location : null,
    });
  }
  return { segments, floating };
}

function unknownDay(input: ExpectedInput, reason: UnknownReason, provenance: ExpectedProvenance[], pins: Partial<ExpectedPins> = {}): ExpectedDay {
  return {
    relationshipId: input.relationshipId,
    date: input.date,
    state: 'unknown',
    reason,
    kind: 'open',
    controlMode: input.arrangement !== null && input.arrangement !== 'not_tracked' ? input.arrangement.controlMode : null,
    zone: input.zone,
    segments: [],
    floatingBreaks: [],
    punchWindow: null,
    coreWindow: null,
    contractualSeconds: 0,
    excused: [],
    excusedSeconds: 0,
    remainingSeconds: 0,
    holiday: null,
    holidayWorkExpected: false,
    flexible: false,
    provenance,
    pins: {
      arrangementRowId: null,
      scheduleVersionId: null,
      templateVersionId: null,
      rosterVersionId: null,
      calendarVersions: input.calendarVersions,
      absenceRefs: [],
      ...pins,
    },
  };
}

/** The day's plan before holidays and absences: a template, a flexible target, rest, or nothing. */
type Plan
  = | { readonly kind: 'template'; readonly template: ShiftTemplateContent; readonly versionId: Id | null }
    | { readonly kind: 'flexible'; readonly targetSeconds: number; readonly coreWindow: { readonly from: LocalTime; readonly to: LocalTime } | null }
    | { readonly kind: 'rest' }
    | { readonly kind: 'open' };

/** Resolves one Expected Day. */
export function resolveExpectedDay(input: ExpectedInput): ExpectedDay {
  const provenance: ExpectedProvenance[] = [];
  if (input.arrangement === 'not_tracked') return unknownDay(input, 'not_tracked', provenance);
  if (input.arrangement === null) return unknownDay(input, 'no_arrangement', provenance);
  const arrangement = input.arrangement;
  provenance.push({ layer: 'arrangement', ref: arrangement.rowId, note: arrangement.controlMode });
  const basePins = { arrangementRowId: arrangement.rowId, scheduleVersionId: input.schedule?.versionId ?? null };
  if (!input.schedule) return unknownDay(input, 'schedule_missing', provenance, basePins);
  provenance.push({ layer: 'schedule', ref: input.schedule.versionId, note: input.schedule.content.kind });

  let plan: Plan;
  let rosterVersionId: Id | null = null;
  if (input.planned) {
    rosterVersionId = input.planned.rosterVersionId;
    provenance.push({ layer: 'roster', ref: input.planned.rosterVersionId, note: input.planned.label });
    plan = input.planned.kind === 'rest' || !input.planned.template
      ? { kind: 'rest' }
      : { kind: 'template', template: input.planned.template, versionId: input.planned.templateVersionId };
  }
  else {
    const content = input.schedule.content;
    if (content.kind === 'rostered') return unknownDay(input, 'roster_unpublished', provenance, basePins);
    if (content.kind === 'as_worked') plan = { kind: 'open' };
    else if (content.kind === 'flexible') {
      const target = content.targets[LocalDate.dayOfWeek(input.date) - 1] ?? 0;
      plan = target > 0 ? { kind: 'flexible', targetSeconds: target, coreWindow: content.coreWindow } : { kind: 'rest' };
    }
    else {
      const anchor = input.anchor ?? input.date;
      const entry = content.cycle[cycleIndex(anchor, input.date, content.cycle.length)] ?? null;
      const template = entry === null ? undefined : input.templates.get(entry);
      if (entry !== null && !template) return unknownDay(input, 'schedule_missing', provenance, basePins);
      plan = entry === null || !template ? { kind: 'rest' } : { kind: 'template', template, versionId: entry };
    }
  }
  if (arrangement.controlMode === 'exempt') plan = { kind: 'open' };
  if (plan.kind === 'template' && plan.versionId) provenance.push({ layer: 'template', ref: plan.versionId, note: null });

  if (input.holiday === 'stale') return unknownDay(input, 'calendar_stale', provenance, { ...basePins, rosterVersionId });
  if (input.holiday) provenance.push({ layer: 'calendar', ref: input.calendarVersions.join(',') || null, note: input.holiday.name });

  let kind: ExpectedKind = plan.kind === 'rest' ? 'rest' : plan.kind === 'open' ? 'open' : 'work';
  let segments: ExpectedSegment[] = [];
  let floating: FloatingBreak[] = [];
  let contractual = 0;
  let punchWindow: ExpectedDay['punchWindow'] = null;
  let coreWindow: ExpectedDay['coreWindow'] = null;
  let treatment: HolidayTreatment | null = null;
  let holidayWorkExpected = false;

  if (plan.kind === 'template') {
    ({ segments, floating } = segmentsOf(plan.template, input.date, input.zone));
    contractual = templateSeconds(plan.template);
    treatment = plan.template.holidayTreatment;
    const timed = segments.filter(segment => segment.kind !== 'break');
    if (timed.length > 0) {
      const first = timed.reduce((min, segment) => (Instant.isBefore(segment.from, min) ? segment.from : min), timed[0]!.from);
      const last = timed.reduce((max, segment) => (Instant.isAfter(segment.to, max) ? segment.to : max), timed[0]!.to);
      punchWindow = {
        from: Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(first) - plan.template.punchWindow.leadSeconds * 1000),
        to: Instant.fromEpochMilliseconds(Instant.toEpochMilliseconds(last) + plan.template.punchWindow.lagSeconds * 1000),
      };
    }
  }
  if (plan.kind === 'flexible') {
    contractual = plan.targetSeconds;
    if (plan.coreWindow) {
      coreWindow = {
        from: Instant.fromLocal(input.date, plan.coreWindow.from, input.zone, 'compatible'),
        to: Instant.fromLocal(input.date, plan.coreWindow.to, input.zone, 'compatible'),
      };
    }
  }

  if (input.holiday && kind === 'work') {
    if (treatment === 'worked_as_normal') {
      // The holiday is part of the regime (a 12x36 shift): the day stays a normal working day.
    }
    else if (treatment === 'worked_as_holiday') {
      kind = 'holiday';
      holidayWorkExpected = true;
    }
    else {
      kind = 'holiday';
      segments = [];
      floating = [];
      contractual = 0;
      punchWindow = null;
      coreWindow = null;
    }
  }
  else if (input.holiday && kind === 'rest') {
    kind = 'holiday';
  }

  if (input.absences.state === 'unavailable') return unknownDay(input, 'absences_unavailable', provenance, { ...basePins, rosterVersionId });
  const excused: Excused[] = [];
  if (input.absences.state === 'known') {
    const work = segments.filter(segment => segment.kind === 'work');
    for (const absence of input.absences.intervals) {
      if (absence.relationshipId !== input.relationshipId || absence.date !== input.date) continue;
      const window = absence.wholeDay || absence.from === null || absence.to === null
        ? { from: Instant.startOfDay(input.date, input.zone), to: Instant.startOfDay(LocalDate.addDays(input.date, 1), input.zone) }
        : { from: absence.from, to: absence.to };
      const covered = absence.wholeDay
        ? contractual
        : work.length > 0
          ? Math.min(contractual, work.reduce((sum, segment) => sum + overlap(segment, window), 0))
          : Math.min(contractual, seconds(window.from, window.to));
      excused.push({
        from: window.from,
        to: window.to,
        wholeDay: absence.wholeDay,
        paid: absence.paid,
        countsAsWorked: absence.countsAsWorked,
        reasonClass: absence.reasonClass,
        sourceRef: absence.sourceRef,
        provisional: absence.provisional,
        seconds: covered,
      });
      provenance.push({ layer: 'absences', ref: absence.sourceRef, note: absence.reasonClass });
    }
  }
  else {
    provenance.push({ layer: 'absences', ref: null, note: 'no_source' });
  }
  const excusedSeconds = Math.min(contractual, excused.reduce((sum, item) => sum + item.seconds, 0));

  return {
    relationshipId: input.relationshipId,
    date: input.date,
    state: 'known',
    reason: null,
    kind,
    controlMode: arrangement.controlMode,
    zone: input.zone,
    segments,
    floatingBreaks: floating,
    punchWindow,
    coreWindow,
    contractualSeconds: contractual,
    excused,
    excusedSeconds,
    remainingSeconds: Math.max(0, contractual - excusedSeconds),
    holiday: input.holiday ? { name: input.holiday.name, treatment } : null,
    holidayWorkExpected,
    flexible: plan.kind === 'flexible',
    provenance,
    pins: {
      arrangementRowId: arrangement.rowId,
      scheduleVersionId: input.schedule.versionId,
      templateVersionId: plan.kind === 'template' ? plan.versionId : null,
      rosterVersionId,
      calendarVersions: input.calendarVersions,
      absenceRefs: excused.map(item => item.sourceRef),
    },
  };
}
