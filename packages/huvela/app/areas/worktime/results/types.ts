/**
 * The response shapes of the `results` group's routes, mirrored on the client, and pure helpers: the
 * findings someone should look at, the geometry of a day's bar, a month shifted by whole months.
 * Positions are derived on render, never stored.
 */
import type { ExpectedDayView } from '../arrangements/types';

export type Severity = 'blocks_closing' | 'needs_treatment' | 'warning' | 'info';
export type Presence = 'in' | 'on_break' | 'out' | 'not_expected' | 'unknown';
export type MarkSource = 'original' | 'included' | 'declared' | 'pre_assigned' | 'exception' | 'disregarded';
export type SliceKind = 'worked' | 'break' | 'standby' | 'declared';

export interface MarkView {
  id: string;
  at: string;
  source: MarkSource;
  journalId: string | null;
  direction: 'in' | 'out' | null;
  annotations: string[];
}

export interface SliceView {
  from: string;
  to: string;
  kind: SliceKind;
  tags: { night: boolean; dayKind: 'normal' | 'rest' | 'holiday'; band?: string; extension?: boolean; source: string; location?: string };
}

export interface FindingView {
  kind: string;
  severity: Severity;
  anchor: string;
  fingerprint: string;
  params: Record<string, string | number>;
  pack: boolean;
  acknowledged: boolean;
  /** Whether the viewer's lens may acknowledge it (a manager or a time specialist). */
  acknowledgeable: boolean;
}

/** An excused interval of the Expected Day (an Absence time off recorded). */
export interface ExcusedView {
  from: string;
  to: string;
  wholeDay: boolean;
  reasonClass: string;
  provisional: boolean;
}

export interface DayView {
  relationshipId: string;
  personId: string;
  date: string;
  fresh: 'stored' | 'computed';
  revision: number | null;
  expected: (ExpectedDayView & { excused: ExcusedView[]; holidayWorkExpected: boolean }) | null;
  zone: string;
  window: { from: string; to: string };
  marks: MarkView[];
  derivedMarks: MarkView[];
  orphans: string[];
  slices: SliceView[];
  quantities: Record<string, number>;
  findings: FindingView[];
  completeness: 'provisional' | 'settled';
  state: 'complete' | 'needs_review' | 'unsupported';
}

/** The read-only subset a timeline needs, including timelines frozen in issued statements. */
export type TimelineDayView = Pick<DayView, 'relationshipId' | 'date' | 'fresh' | 'completeness' | 'state' | 'zone' | 'window' | 'quantities'> & {
  readonly expected: null | {
    readonly state: string;
    readonly reason: string | null;
    readonly kind: string;
    readonly remainingSeconds: number;
    readonly segments: readonly { readonly kind: string; readonly from: string; readonly to: string }[];
    readonly excused: readonly { readonly from: string; readonly to: string }[];
  };
  readonly marks: readonly Pick<MarkView, 'id' | 'at' | 'source'>[];
  readonly derivedMarks: readonly Pick<MarkView, 'id' | 'at' | 'source'>[];
  readonly orphans: readonly string[];
  readonly slices: readonly SliceView[];
  readonly findings: readonly FindingView[];
};

export interface AttentionRow {
  relationshipId: string;
  personId: string;
  name: string | null;
  date: string;
  blocking: number;
  attention: number;
  findings: FindingView[];
}

export interface BoardRow {
  relationshipId: string;
  personId: string;
  name: string | null;
  presence: Presence;
  lastMarkAt: string | null;
  zone: string | null;
  expectedKind: 'work' | 'rest' | 'holiday' | 'open' | null;
  expectedState: 'known' | 'unknown' | null;
  expectedFrom: string | null;
  expectedTo: string | null;
  lateSeconds: number;
  attention: number;
  alerts: string[];
}

export interface TeamBoardView {
  date: string;
  managesAnyone: boolean;
  rows: BoardRow[];
}

export interface StatementView {
  relationshipId: string;
  month: string;
  from: string;
  to: string;
  provisional: true;
  days: DayView[];
  weeks: { from: string; to: string; quantities: Record<string, number> }[];
  totals: Record<string, number>;
}

/** The quantities a statement and a day show, in reading order. */
export const SHOWN_QUANTITIES = [
  'expected', 'worked', 'regular', 'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday', 'night_clock', 'night_converted_extra',
  'break_taken', 'break_suppressed', 'late', 'early_leave', 'deficit', 'excused', 'standby', 'on_premises_standby',
] as const;

/** The period quantities a statement adds. */
export const PERIOD_QUANTITIES = ['overtime_weekly', 'deficit_weekly', 'weekly_rest_lost_days'] as const;

/** The one blocking finding a manager may settle by acknowledging it: "no absence". */
export const NO_ABSENCE_FINDING = 'no_marks_expected_day';

export const SEVERITY_ORDER: readonly Severity[] = ['blocks_closing', 'needs_treatment', 'warning', 'info'];

/** The UI colour of a severity; always shown with its label and icon. */
export function severityColor(severity: Severity): 'error' | 'warning' | 'info' | 'neutral' {
  if (severity === 'blocks_closing') return 'error';
  if (severity === 'needs_treatment') return 'warning';
  if (severity === 'warning') return 'info';
  return 'neutral';
}

/** The icon of a severity, so that colour never carries it alone. */
export function severityIcon(severity: Severity): string {
  if (severity === 'blocks_closing') return 'i-lucide-octagon-alert';
  if (severity === 'needs_treatment') return 'i-lucide-triangle-alert';
  if (severity === 'warning') return 'i-lucide-info';
  return 'i-lucide-circle-dot';
}

/** The findings someone should look at, worst first. */
export function openFindings(findings: readonly FindingView[]): FindingView[] {
  return findings
    .filter(item => item.severity !== 'info' && !item.acknowledged)
    .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity));
}

/** A calendar month as `YYYY-MM`, shifted by whole months. */
export function shiftMonth(month: string, by: number): string {
  const [year = 1970, value = 1] = month.split('-').map(Number);
  const index = year * 12 + (value - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The tone of a part of the day's bar. */
export type BarTone = 'worked' | 'overtime' | 'break' | 'standby' | 'expected' | 'excused';

/** A part of the day's bar, positioned as percentages of the day's window. */
export interface BarPart {
  readonly id: string;
  readonly lane: 'expected' | 'actual';
  readonly tone: BarTone;
  /** Night time (a pattern on the bar, and words in its details). */
  readonly night: boolean;
  readonly left: number;
  readonly width: number;
  readonly from: string;
  readonly to: string;
  readonly seconds: number;
  /** The slice's band (`regular`, `overtime_band_1`...), or the slice kind for breaks and standby. */
  readonly label: string;
}

/** A mark on the day's bar, positioned as a percentage of the window. */
export interface BarTick {
  readonly id: string;
  readonly at: string;
  readonly left: number;
  readonly source: MarkSource;
  readonly orphan: boolean;
}

const ms = (instant: string) => Date.parse(instant);

/** Where every slice, expected segment, absence and mark of a day sits on its bar. */
export function dayBar(day: Pick<TimelineDayView, 'window' | 'slices' | 'marks' | 'derivedMarks' | 'orphans' | 'expected'>): { parts: BarPart[]; ticks: BarTick[] } {
  const start = ms(day.window.from);
  const length = Math.max(1, ms(day.window.to) - start);
  const position = (from: string, to: string) => {
    const left = Math.min(100, Math.max(0, ((ms(from) - start) / length) * 100));
    const right = Math.min(100, Math.max(0, ((ms(to) - start) / length) * 100));
    return { left, width: Math.max(0, right - left) };
  };
  const parts: BarPart[] = [];
  for (const [index, segment] of (day.expected?.segments ?? []).entries()) {
    if (segment.kind !== 'work') continue;
    parts.push({ id: `expected:${index}`, lane: 'expected', tone: 'expected', night: false, ...position(segment.from, segment.to), from: segment.from, to: segment.to, seconds: (ms(segment.to) - ms(segment.from)) / 1000, label: 'expected' });
  }
  for (const [index, item] of (day.expected?.excused ?? []).entries()) {
    parts.push({ id: `excused:${index}`, lane: 'expected', tone: 'excused', night: false, ...position(item.from, item.to), from: item.from, to: item.to, seconds: (ms(item.to) - ms(item.from)) / 1000, label: 'excused' });
  }
  for (const [index, slice] of day.slices.entries()) {
    const band = slice.tags.band ?? slice.kind;
    const tone: BarTone = slice.kind === 'break'
      ? 'break'
      : slice.kind === 'standby'
        ? 'standby'
        : band === 'regular' ? 'worked' : 'overtime';
    parts.push({ id: `slice:${index}`, lane: 'actual', tone, night: slice.tags.night, ...position(slice.from, slice.to), from: slice.from, to: slice.to, seconds: Math.round((ms(slice.to) - ms(slice.from)) / 1000), label: slice.kind === 'worked' || slice.kind === 'declared' ? band : slice.kind });
  }
  const ticks = [...day.marks, ...day.derivedMarks]
    .filter((mark, index, list) => list.findIndex(other => other.id === mark.id) === index)
    .sort((a, b) => ms(a.at) - ms(b.at))
    .map(mark => ({ id: mark.id, at: mark.at, left: position(mark.at, mark.at).left, source: mark.source, orphan: day.orphans.includes(mark.id) }));
  return { parts, ticks };
}

/** The window's hour ticks (every `step` hours), as percentages, with their wall time. */
export function hourTicks(window: { from: string; to: string }, zone: string, step = 6): { left: number; label: string }[] {
  const start = ms(window.from);
  const length = Math.max(1, ms(window.to) - start);
  const out: { left: number; label: string }[] = [];
  const format = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone });
  for (let at = start; at <= start + length; at += step * 3_600_000) {
    out.push({ left: ((at - start) / length) * 100, label: format.format(new Date(at)) });
  }
  return out;
}
