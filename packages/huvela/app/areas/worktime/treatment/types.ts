/**
 * The response shapes of the `treatment` group's routes, as the client reads them (mirrors of the
 * server views; client code never imports `server/`), and the pure helpers its screens share.
 */
export type TreatmentState = 'draft' | 'requested' | 'approved' | 'applied' | 'rejected' | 'withdrawn' | 'needs_revision' | 'superseded';
export type TreatmentOrigin = 'worker' | 'manager' | 'hr';
export type OperationKind = 'include' | 'disregard' | 'pair';
export type Deviation = 'late' | 'early_leave' | 'missing_hours' | 'unplanned_work' | 'short_break';
export type Disposition = 'excused_paid' | 'excused_unpaid' | 'compensate_from_bank' | 'none';
export type ContestState = 'open' | 'upheld' | 'partly_upheld' | 'dismissed' | 'withdrawn';

export const DEVIATIONS: readonly Deviation[] = ['late', 'early_leave', 'missing_hours', 'unplanned_work', 'short_break'];
export const DISPOSITIONS: readonly Disposition[] = ['excused_paid', 'excused_unpaid', 'compensate_from_bank', 'none'];

export interface OperationView {
  readonly id: string;
  readonly kind: OperationKind;
  readonly targetJournalId: string | null;
  readonly instant: string | null;
  readonly timeZone: string | null;
  readonly direction: 'in' | 'out' | null;
  readonly pairDay: string | null;
  readonly reasonCode: string | null;
  readonly note: string | null;
}

export interface JustificationView {
  readonly id: string;
  readonly deviation: Deviation;
  readonly reasonCode: string;
  readonly disposition: Disposition;
  readonly seconds: number | null;
  readonly note: string | null;
}

/** Who a row is about and who asked, by name (`null` when no name is known). */
interface Names {
  readonly personName: string | null;
  readonly requesterName: string | null;
}

export interface TreatmentRequestView extends Names {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly operationalDay: string;
  readonly state: TreatmentState;
  readonly origin: TreatmentOrigin;
  readonly reason: string | null;
  readonly needsSecondHolder: boolean;
  readonly decisionComment: string | null;
  readonly operations: readonly OperationView[];
  readonly justifications: readonly JustificationView[];
  readonly version: number;
}

export interface DeclaredTimeView extends Names {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly operationalDay: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timeZone: string;
  readonly reasonCode: string;
  readonly note: string | null;
  readonly state: 'requested' | 'applied' | 'rejected' | 'withdrawn';
  readonly origin: TreatmentOrigin;
  readonly decisionComment: string | null;
  readonly version: number;
}

export interface ContestView {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly target: 'treatment' | 'day' | 'statement';
  readonly targetId: string | null;
  readonly operationalDay: string | null;
  readonly text: string;
  readonly state: ContestState;
  readonly answer: string | null;
  readonly version: number;
}

export interface TreatmentLists {
  readonly requests: readonly TreatmentRequestView[];
  readonly declared: readonly DeclaredTimeView[];
  readonly contests: readonly ContestView[];
  /** Rows of the viewer's population whose time records their access does not include. */
  readonly hidden: number;
}

export interface AdjustmentMark {
  readonly journalId: string;
  readonly punchedAt: string;
  readonly localDate: string;
  readonly localTime: string;
  readonly timeZone: string;
}

export interface AdjustmentContext {
  readonly relationshipId: string;
  readonly day: string;
  readonly timeZone: string | null;
  readonly marks: readonly AdjustmentMark[];
  readonly open: readonly TreatmentRequestView[];
  readonly reasons: readonly { readonly code: string; readonly labels: Readonly<Record<string, string>>; readonly labelKey: string | null }[];
}

export type OperationInput
  = | { readonly kind: 'include'; readonly instant: string; readonly timeZone: string; readonly direction?: 'in' | 'out' | null; readonly reasonCode: string; readonly note?: string | null }
    | { readonly kind: 'disregard'; readonly targetJournalId: string; readonly reasonCode?: string | null; readonly note?: string | null }
    | { readonly kind: 'pair'; readonly targetJournalId: string; readonly direction?: 'in' | 'out' | null; readonly pairDay?: string | null; readonly reasonCode?: string | null };

export interface RequestTreatmentInput {
  readonly relationshipId: string;
  readonly requestId?: string | null;
  readonly day: string;
  readonly operations: readonly OperationInput[];
  readonly justifications: readonly { readonly deviation: Deviation; readonly reasonCode: string; readonly disposition: Disposition; readonly seconds?: number | null; readonly note?: string | null }[];
  readonly reason?: string | null;
  readonly submit?: boolean;
}

export interface DeclareTimeInput {
  readonly relationshipId: string;
  readonly day: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timeZone: string;
  readonly reasonCode: string;
  readonly note?: string | null;
}

/** A state's badge color. */
export function stateColor(state: string): 'success' | 'warning' | 'error' | 'neutral' | 'info' {
  if (state === 'applied' || state === 'upheld') return 'success';
  if (state === 'requested' || state === 'open' || state === 'needs_revision' || state === 'approved') return 'warning';
  if (state === 'rejected' || state === 'dismissed') return 'error';
  if (state === 'draft' || state === 'partly_upheld') return 'info';
  return 'neutral';
}

/**
 * The instant of a local wall time on a date in an IANA zone (the zone's offset at that moment, two
 * passes to settle across a daylight-saving change).
 */
export function instantOf(date: string, time: string, zone: string): string {
  const guess = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  const offsetAt = (ms: number) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .reduce<Record<string, string>>((all, part) => ({ ...all, [part.type]: part.value }), {});
    const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    return local - ms;
  };
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first)).toISOString();
}

/** A reason's label: the Organization's own in the locale, else the system key, else the code. */
export function reasonLabel(reason: AdjustmentContext['reasons'][number], locale: string, t: (key: string) => string): string {
  return reason.labels[locale] ?? (reason.labelKey ? t(reason.labelKey) : reason.code);
}

/** A local date as the lists show it ("ter., 10 de nov."), read at noon UTC so no zone moves it. */
export function dayLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

/** What the form starts with: the action, and the deviation a Justification is about. */
export interface FormPrefill {
  readonly day: string;
  readonly action: 'include' | 'disregard' | 'justify' | 'declare';
  readonly deviation: Deviation | null;
  /** A wall time (`HH:MM`) for an inclusion, when the screen knows where the gap is. */
  readonly time: string | null;
}

const DEVIATION_FINDINGS: readonly string[] = DEVIATIONS;

/**
 * The form a day's findings suggest: a missing mark is an inclusion, a probable duplicate a
 * disregard, a deviation inside the day its Justification; anything else starts with an
 * inclusion. The worker still chooses: nothing is sent until they submit.
 */
export function prefillFor(day: string, findingKinds: readonly string[], time: string | null = null): FormPrefill {
  if (findingKinds.includes('odd_marks')) return { day, action: 'include', deviation: null, time };
  if (findingKinds.includes('probable_duplicate')) return { day, action: 'disregard', deviation: null, time: null };
  const deviation = findingKinds.find(kind => DEVIATION_FINDINGS.includes(kind)) as Deviation | undefined;
  if (deviation) return { day, action: 'justify', deviation, time: null };
  return { day, action: 'include', deviation: null, time };
}

/** What the worker contests: a treatment someone else applied, or a day. */
export interface ContestTarget {
  readonly relationshipId: string;
  readonly target: 'treatment' | 'day';
  readonly targetId: string | null;
  readonly day: string;
}
