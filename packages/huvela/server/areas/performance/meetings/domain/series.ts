/**
 * The pure rules of 1:1 Series and Meetings: the cadence and the date of the next Meeting, cadence
 * health ("no 1:1 held in 60 days"), who may start which kind, the Meeting's state changes, the
 * action items a successor series inherits, and the `.ics` text of a Meeting (a date and a link,
 * never content). No database, no clock: the caller passes the dates.
 */
import { LocalDate, type LocalTime, type TimeZone } from '../../../../kernel/time';

export const SERIES_KINDS = ['manager_report', 'skip_level', 'peer', 'mentor'] as const;
export type SeriesKind = (typeof SERIES_KINDS)[number];

export const CADENCES = ['weekly', 'biweekly', 'monthly', 'none'] as const;
export type Cadence = (typeof CADENCES)[number];

export const SERIES_STATES = ['proposed', 'active', 'ended'] as const;
export type SeriesState = (typeof SERIES_STATES)[number];

/**
 * Why a series ended: the reporting line changed (a reaction to `people.management.changed.v1`), a
 * participant ended it, the other person declined the proposal, or the Mentoring Relationship
 * closed (`learning`'s port).
 */
export const END_REASONS = ['reporting_line_changed', 'ended_by_participant', 'declined', 'mentoring_closed'] as const;
export type EndReason = (typeof END_REASONS)[number];

export const MEETING_STATES = ['planned', 'held', 'skipped', 'cancelled'] as const;
export type MeetingState = (typeof MEETING_STATES)[number];

export const ACTION_ITEM_STATES = ['open', 'done', 'cancelled'] as const;
export type ActionItemState = (typeof ACTION_ITEM_STATES)[number];

/** The typed references an agenda item may carry; each renders only for a viewer who may read its target. */
export const AGENDA_REFERENCE_KINDS = ['goal', 'feedback', 'review', 'development_action'] as const;
export type AgendaReferenceKind = (typeof AGENDA_REFERENCE_KINDS)[number];

/** Days without a held Meeting after which cadence health reads `stale`. */
export const STALE_AFTER_DAYS = 60;

/** Days the outgoing manager keeps reading their own Author Notes of an ended series. */
export const AUTHOR_NOTES_GRACE_DAYS = 30;

/**
 * The kinds that start `active` when their initiator starts them: a manager starts a
 * `manager_report` series, and `learning` opens a `mentor` series once both people accepted the
 * pair. The others start `proposed` and wait for the other person.
 */
export function startsActive(kind: SeriesKind, via: 'command' | 'mentoring_port'): boolean {
  if (kind === 'manager_report') return true;
  return kind === 'mentor' && via === 'mentoring_port';
}

/** The date of the next Meeting after one on `from`, by cadence; `null` for `none`. */
export function nextMeetingOn(cadence: Cadence, from: LocalDate): LocalDate | null {
  switch (cadence) {
    case 'weekly': return LocalDate.addDays(from, 7);
    case 'biweekly': return LocalDate.addDays(from, 14);
    case 'monthly': return LocalDate.addMonths(from, 1);
    case 'none': return null;
  }
}

/** A Meeting's allowed state changes: `planned → held | skipped | cancelled`, and back to `planned` from `skipped` or `cancelled`. */
export function canMoveMeeting(from: MeetingState, to: MeetingState): boolean {
  if (from === to) return false;
  if (from === 'planned') return to !== 'planned';
  return to === 'planned' && from !== 'held';
}

export type CadenceHealth = 'healthy' | 'stale' | 'not_started';

export interface HealthInput {
  readonly state: SeriesState;
  /** The day the series became active (or was proposed). */
  readonly since: LocalDate;
  /** The date of the last Meeting marked held, if any. */
  readonly lastHeldOn: LocalDate | null;
  readonly today: LocalDate;
}

/**
 * Cadence health as the second-level manager and HR see it: `stale` when no Meeting was held in the
 * last 60 days (counted from the series' start when none was ever held), `not_started` for a
 * proposed series, else `healthy`. An ended series reads as it stood when it ended, so the caller
 * passes its last day.
 */
export function cadenceHealthOf(input: HealthInput): { readonly health: CadenceHealth; readonly daysSinceHeld: number | null } {
  if (input.state === 'proposed') return { health: 'not_started', daysSinceHeld: null };
  const from = input.lastHeldOn ?? input.since;
  const days = LocalDate.daysBetween(from, input.today);
  return { health: days > STALE_AFTER_DAYS ? 'stale' : 'healthy', daysSinceHeld: input.lastHeldOn ? LocalDate.daysBetween(input.lastHeldOn, input.today) : null };
}

/** Whether the outgoing participant of an ended series still reads their own Author Notes on `today`. */
export function authorNotesReadable(endedOn: LocalDate | null, today: LocalDate): boolean {
  if (endedOn === null) return true;
  return LocalDate.daysBetween(endedOn, today) < AUTHOR_NOTES_GRACE_DAYS;
}

export interface CarriedItem {
  readonly id: string;
  readonly state: ActionItemState;
  readonly ownerPersonId: string;
}

/**
 * The action items a successor series inherits when a `manager_report` series ends on a change of
 * reporting line: the report's open items only. The outgoing manager's own items stay behind.
 */
export function itemsToCarry<T extends CarriedItem>(items: readonly T[], reportPersonId: string): T[] {
  return items.filter(item => item.state === 'open' && item.ownerPersonId === reportPersonId);
}

export interface IcsInput {
  /** Stable across exports, so a calendar updates the same event. */
  readonly uid: string;
  readonly date: LocalDate;
  readonly time: LocalTime | null;
  readonly zone: TimeZone | null;
  /** Minutes; one hour when absent. */
  readonly durationMinutes?: number;
  /** A generic title such as "1:1": never names, agenda or notes. */
  readonly summary: string;
  /** The link to the series in Huvela. */
  readonly url: string;
  readonly cancelled: boolean;
  /** `DTSTAMP`, as `YYYYMMDDTHHMMSSZ`. */
  readonly stamp: string;
}

/** Escapes a text value of an iCalendar property (RFC 5545, 3.3.11). */
function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

const compactDate = (date: LocalDate) => date.replace(/-/g, '');
const compactTime = (time: LocalTime) => time.replace(/:/g, '').padEnd(6, '0').slice(0, 6);

function plusMinutes(time: LocalTime, minutes: number): { time: string; nextDay: boolean } {
  const [hours = 0, mins = 0, secs = 0] = time.split(':').map(Number);
  const total = hours * 60 + mins + minutes;
  const day = 24 * 60;
  const within = ((total % day) + day) % day;
  const text = `${String(Math.floor(within / 60)).padStart(2, '0')}${String(within % 60).padStart(2, '0')}${String(secs).padStart(2, '0')}`;
  return { time: text, nextDay: total >= day };
}

/**
 * One Meeting as an iCalendar file: the date (all day when no time is set), the time in its zone, a
 * generic summary and the link. No agenda, no notes, no names.
 */
export function icsText(input: IcsInput): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Imans//Huvela//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT'];
  lines.push(`UID:${escapeText(input.uid)}`, `DTSTAMP:${input.stamp}`);
  if (input.time === null) {
    lines.push(`DTSTART;VALUE=DATE:${compactDate(input.date)}`, `DTEND;VALUE=DATE:${compactDate(LocalDate.addDays(input.date, 1))}`);
  }
  else {
    const end = plusMinutes(input.time, input.durationMinutes ?? 60);
    const endDate = end.nextDay ? LocalDate.addDays(input.date, 1) : input.date;
    const zone = input.zone ? `;TZID=${input.zone}` : '';
    lines.push(`DTSTART${zone}:${compactDate(input.date)}T${compactTime(input.time)}`, `DTEND${zone}:${compactDate(endDate)}T${end.time}`);
  }
  lines.push(`SUMMARY:${escapeText(input.summary)}`, `URL:${escapeText(input.url)}`, `STATUS:${input.cancelled ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}
