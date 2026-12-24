/**
 * Work Schedules and Shift Templates as values. Pure.
 *
 * - A **Shift Template** is an ordered list of segments in local wall time, each `work`, `break` or
 *   `standby`, with a day offset (0 the Operational Day, 1 the next day), so a night shift is one
 *   template. A break is a fixed window or a duration, paid or unpaid, `punched` or `pre_assigned`.
 *   The template carries its punch window (lead and lag around the shift, used to attribute marks)
 *   and its holiday treatment.
 * - A **Work Schedule** is one of four kinds: `pattern` (a cycle of n days, each a template or a
 *   rest day: a week is a 7-day cycle, 12x36 a 2-day cycle), `flexible` (a target per weekday and
 *   an optional core window), `rostered` (the published roster is the whole plan) and `as_worked`
 *   (no expectation).
 *
 * The checks here are structural; what the law says about a schedule is the pack's
 * `validateArrangement`.
 */
import type { Id } from '../../../../kernel/ids';
import { LocalDate, LocalTime } from '../../../../kernel/time';

export const SCHEDULE_KINDS = ['pattern', 'flexible', 'rostered', 'as_worked'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const SEGMENT_KINDS = ['work', 'break', 'standby'] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

export const BREAK_RECORDINGS = ['punched', 'pre_assigned'] as const;
export type BreakRecording = (typeof BREAK_RECORDINGS)[number];

export const STANDBY_LOCATIONS = ['remote', 'on_premises'] as const;
export type StandbyLocation = (typeof STANDBY_LOCATIONS)[number];

export const HOLIDAY_TREATMENTS = ['off', 'worked_as_normal', 'worked_as_holiday'] as const;
export type HolidayTreatment = (typeof HOLIDAY_TREATMENTS)[number];

/** How the Operational Day of a shift is chosen: the local date on which its first segment starts. */
export const ATTRIBUTION_RULES = ['start_date'] as const;
export type AttributionRule = (typeof ATTRIBUTION_RULES)[number];

/** The longest a template may span: two calendar days of wall time. */
const MAX_SPAN_SECONDS = 2 * 86_400;
/** The longest punch window either side of a shift. */
export const MAX_PUNCH_WINDOW_SECONDS = 6 * 3600;

/** A wall-clock time on the Operational Day (`day: 0`) or the next day (`day: 1`). */
export interface WallTime {
  readonly day: 0 | 1;
  readonly time: LocalTime;
}

export interface WorkSegment {
  readonly kind: 'work';
  readonly from: WallTime;
  readonly to: WallTime;
}

/**
 * A break: a fixed window (`from` and `to`) or only a duration taken somewhere inside the work
 * (`from` and `to` null). `durationSeconds` is the window's length for a fixed break.
 */
export interface BreakSegment {
  readonly kind: 'break';
  readonly from: WallTime | null;
  readonly to: WallTime | null;
  readonly durationSeconds: number;
  readonly paid: boolean;
  readonly recording: BreakRecording;
}

export interface StandbySegment {
  readonly kind: 'standby';
  readonly from: WallTime;
  readonly to: WallTime;
  readonly location: StandbyLocation;
}

export type Segment
  = | WorkSegment
    | BreakSegment
    | StandbySegment;

/** The content of one Shift Template version. */
export interface ShiftTemplateContent {
  readonly segments: readonly Segment[];
  readonly attribution: AttributionRule;
  readonly punchWindow: { readonly leadSeconds: number; readonly lagSeconds: number };
  readonly holidayTreatment: HolidayTreatment;
}

/** The content of one Work Schedule version, by kind. */
export type ScheduleContent
  = | { readonly kind: 'pattern'; readonly cycle: readonly (Id | null)[] }
    | { readonly kind: 'flexible'; readonly targets: readonly number[]; readonly coreWindow: { readonly from: LocalTime; readonly to: LocalTime } | null }
    | { readonly kind: 'rostered' }
    | { readonly kind: 'as_worked' };

/** A structural problem of a template or a schedule: the field and the rule's copy suffix. */
export interface ShapeIssue {
  readonly field: readonly (string | number)[];
  readonly rule: string;
}

/** Seconds from the start of the Operational Day's wall clock. */
export const wallSeconds = (wall: WallTime): number => wall.day * 86_400 + LocalTime.secondOfDay(wall.time);

const span = (from: WallTime, to: WallTime) => wallSeconds(to) - wallSeconds(from);

/** Checks a template's segments: ordered, inside two days, work present, breaks inside the work. */
export function checkTemplate(content: ShiftTemplateContent): ShapeIssue[] {
  const issues: ShapeIssue[] = [];
  const works = content.segments.filter((segment): segment is WorkSegment => segment.kind === 'work');
  if (works.length === 0) issues.push({ field: ['segments'], rule: 'template_needs_work' });
  let previousEnd = -1;
  content.segments.forEach((segment, index) => {
    if (segment.kind === 'break' && (segment.from === null || segment.to === null)) {
      if (segment.from !== segment.to) issues.push({ field: ['segments', index], rule: 'break_window_incomplete' });
      if (!Number.isSafeInteger(segment.durationSeconds) || segment.durationSeconds <= 0) issues.push({ field: ['segments', index, 'durationSeconds'], rule: 'break_duration' });
      return;
    }
    const from = (segment as WorkSegment).from;
    const to = (segment as WorkSegment).to;
    const start = wallSeconds(from);
    const end = wallSeconds(to);
    if (end <= start) issues.push({ field: ['segments', index], rule: 'segment_order' });
    if (end > MAX_SPAN_SECONDS) issues.push({ field: ['segments', index], rule: 'segment_too_long' });
    if (start < previousEnd) issues.push({ field: ['segments', index], rule: 'segment_overlap' });
    previousEnd = Math.max(previousEnd, end);
    if (segment.kind === 'break' && segment.durationSeconds !== end - start) issues.push({ field: ['segments', index, 'durationSeconds'], rule: 'break_duration' });
  });
  if (works.length > 0) {
    const first = Math.min(...works.map(work => wallSeconds(work.from)));
    const last = Math.max(...works.map(work => wallSeconds(work.to)));
    if (first >= 86_400) issues.push({ field: ['segments'], rule: 'template_starts_next_day' });
    content.segments.forEach((segment, index) => {
      if (segment.kind !== 'break' || segment.from === null || segment.to === null) return;
      if (wallSeconds(segment.from) < first || wallSeconds(segment.to) > last) issues.push({ field: ['segments', index], rule: 'break_outside_work' });
    });
    const floating = content.segments.filter((segment): segment is BreakSegment => segment.kind === 'break' && segment.from === null);
    const floatingSeconds = floating.reduce((sum, segment) => sum + segment.durationSeconds, 0);
    if (floating.length > 0 && floatingSeconds >= workSeconds(content)) issues.push({ field: ['segments'], rule: 'break_longer_than_work' });
  }
  const { leadSeconds, lagSeconds } = content.punchWindow;
  for (const [field, value] of [['leadSeconds', leadSeconds], ['lagSeconds', lagSeconds]] as const) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PUNCH_WINDOW_SECONDS) issues.push({ field: ['punchWindow', field], rule: 'punch_window' });
  }
  return issues;
}

/** The seconds of work segments, before breaks are taken out. */
function workSeconds(content: ShiftTemplateContent): number {
  return content.segments.reduce((sum, segment) => (segment.kind === 'work' ? sum + span(segment.from, segment.to) : sum), 0);
}

/**
 * The contractual seconds of a template: the work segments, plus the paid breaks placed between
 * them (paid time), minus the unpaid breaks that only have a duration (taken somewhere inside the
 * work). A fixed unpaid break lies between work segments and is not counted; standby is not work
 * and is not added.
 */
export function templateSeconds(content: ShiftTemplateContent): number {
  let total = workSeconds(content);
  for (const segment of content.segments) {
    if (segment.kind !== 'break') continue;
    const fixed = segment.from !== null && segment.to !== null;
    if (fixed && segment.paid) total += segment.durationSeconds;
    if (!fixed && !segment.paid) total -= segment.durationSeconds;
  }
  return Math.max(0, total);
}

/** Checks a schedule's content against the templates it may use. */
export function checkSchedule(content: ScheduleContent, knownTemplateVersions: ReadonlySet<Id>): ShapeIssue[] {
  const issues: ShapeIssue[] = [];
  if (content.kind === 'pattern') {
    if (content.cycle.length < 1 || content.cycle.length > 56) issues.push({ field: ['cycle'], rule: 'cycle_length' });
    if (content.cycle.every(entry => entry === null)) issues.push({ field: ['cycle'], rule: 'cycle_without_work' });
    content.cycle.forEach((entry, index) => {
      if (entry !== null && !knownTemplateVersions.has(entry)) issues.push({ field: ['cycle', index], rule: 'unknown_template' });
    });
  }
  if (content.kind === 'flexible') {
    if (content.targets.length !== 7) issues.push({ field: ['targets'], rule: 'targets_week' });
    content.targets.forEach((seconds, index) => {
      if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 86_400) issues.push({ field: ['targets', index], rule: 'target_seconds' });
    });
    if (content.targets.every(seconds => seconds === 0)) issues.push({ field: ['targets'], rule: 'cycle_without_work' });
    if (content.coreWindow && LocalTime.compare(content.coreWindow.from, content.coreWindow.to) >= 0) issues.push({ field: ['coreWindow'], rule: 'core_window' });
  }
  return issues;
}

/**
 * Day 0 of a cycle the Arrangement anchors itself (no Crew): a weekly cycle (7, 14... days) starts
 * on the Monday of the effective week, so its days fall on the weekdays the editor showed; any
 * other cycle starts on the effective date.
 */
export function defaultAnchor(cycleLength: number, effectiveDate: LocalDate): LocalDate {
  return cycleLength % 7 === 0 ? LocalDate.addDays(effectiveDate, 1 - LocalDate.dayOfWeek(effectiveDate)) : effectiveDate;
}

/** The position of a date in a cycle of `length` days anchored on `anchor` (day 0), also before the anchor. */
export function cycleIndex(anchor: LocalDate, date: LocalDate, length: number): number {
  const offset = LocalDate.daysBetween(anchor, date) % length;
  return offset < 0 ? offset + length : offset;
}

/**
 * The average seconds per week a schedule asks for: the cycle's contractual seconds spread over
 * its days, times seven, for display and for comparing with contracted hours. `null` for rostered
 * and as-worked schedules, which state no expectation of their own.
 */
export function weeklySeconds(content: ScheduleContent, templates: ReadonlyMap<Id, ShiftTemplateContent>): number | null {
  if (content.kind === 'flexible') return content.targets.reduce((sum, seconds) => sum + seconds, 0);
  if (content.kind !== 'pattern') return null;
  const total = content.cycle.reduce((sum, entry) => {
    const template = entry === null ? null : templates.get(entry);
    return sum + (template ? templateSeconds(template) : 0);
  }, 0);
  return Math.round(total * 7 / content.cycle.length);
}

/** Every template version a schedule's content refers to. */
export function templatesOf(content: ScheduleContent): Id[] {
  return content.kind === 'pattern' ? [...new Set(content.cycle.filter((entry): entry is Id => entry !== null))] : [];
}
