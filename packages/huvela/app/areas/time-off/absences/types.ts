/**
 * The response and request shapes of the `absences` routes, mirrored for the screens (client code
 * never imports `server/`), and the pure helpers the tab, the list and the forms share.
 */
import type { AbsenceCategory, TypeName } from '../types';

export const TIME_OFF_TAB = 'absences.time-off';

export type AbsenceState = 'reported' | 'confirmed' | 'cancelled' | 'dismissed';
export type DayPart = 'full' | 'first_half' | 'second_half' | 'interval';

export interface AbsenceRow {
  readonly id: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly type: TypeName | null;
  readonly category: AbsenceCategory | null;
  readonly shownType: TypeName | null;
  readonly shownCategory: AbsenceCategory | null;
  readonly state: AbsenceState;
  readonly origin: string;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly dayPart: DayPart;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly expectedEnd: string | null;
  readonly expectedEndEstimated: boolean;
  readonly actualReturnOn: string | null;
  readonly interruptedOn: string | null;
  readonly evidenceOnly: boolean;
  readonly inProgress: boolean;
  readonly version: number;
}

export interface AbsenceListView {
  readonly items: readonly AbsenceRow[];
  readonly truncated: boolean;
}

export type Counts = boolean | 'needs_review';

export interface Treatment {
  readonly contractEffect: 'none' | 'interruption' | 'suspension';
  readonly payer: 'employer' | 'social_security' | 'employer_reimbursed' | 'none' | 'pending';
  readonly serviceTimeCounts: Counts;
  readonly countsForVacationAcquisition: Counts;
  readonly countsForAnnualBonus: Counts;
  readonly depositsDue: Counts;
  readonly status: 'provisional' | 'final';
  readonly basisKey: string;
  readonly legalSource: string | null;
  readonly pack: string;
  readonly release: string;
}

export interface QuantityBasis {
  readonly method: 'counted' | 'assumed' | 'open';
  readonly days: number;
  readonly skipped: number;
  readonly calendarVersions: readonly string[];
}

export interface SegmentView {
  readonly id: string;
  readonly sequence: number;
  readonly kind: string;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly dayPart: DayPart;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly quantity: string | null;
  readonly unit: string;
  readonly basis: QuantityBasis;
  readonly status: 'provisional' | 'final';
  readonly treatment: Treatment | null;
  readonly supersedes: string | null;
  readonly removed: boolean;
  readonly recordedAt: string;
  readonly reason: string | null;
}

export interface LockTouch {
  readonly lockId: string;
  readonly owner: string;
  readonly kind: string;
  readonly from: string;
  readonly to: string;
}

export interface AbsenceDetail extends AbsenceRow {
  readonly note: string | null;
  readonly cancelReason: string | null;
  readonly interruptionCause: string | null;
  /** The Safety Occurrence or Accident Report the absence follows, opaque; `null` without one or without the class. */
  readonly occurrenceRef: { readonly kind: 'occurrence' | 'accident_report'; readonly id: string } | null;
  /** The day an occupational nexus was recognised. */
  readonly nexusRecognisedOn: string | null;
  readonly segments: readonly SegmentView[];
  readonly history: readonly SegmentView[];
  readonly locks: readonly LockTouch[];
  readonly recordsOnly: boolean;
  readonly can: { readonly change: boolean; readonly correct: boolean; readonly cancel: boolean };
}

export interface AbsencePreview {
  readonly action: string;
  readonly touched: { readonly from: string; readonly to: string | null };
  readonly retroactive: boolean;
  readonly locks: readonly LockTouch[];
  readonly needsBackdate: boolean;
  readonly allowed: boolean;
  readonly segments: readonly { readonly kind: string; readonly startsOn: string; readonly endsOn: string | null; readonly quantity: string | null; readonly basis: QuantityBasis }[];
  readonly collisions: readonly { readonly absenceId: string; readonly outcome: string; readonly reasonKey: string }[];
  readonly evidenceOnly: boolean;
  readonly token: string;
}

export interface AbsenceResult {
  readonly id: string;
  readonly version: number;
  readonly state: AbsenceState;
  readonly startsOn: string;
  readonly endsOn: string | null;
}

export interface RecordPayload {
  readonly relationshipId: string;
  readonly typeCode: string;
  readonly startsOn: string;
  readonly endsOn: string | null;
  readonly dayPart: DayPart;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly expectedEndEstimated: boolean;
  readonly note: string | null;
  readonly previewToken: string | null;
}

/** A relationship a record form may choose, named for the viewer. */
export interface RelationshipChoice {
  readonly id: string;
  readonly legalEntityId: string;
  readonly label: string;
}

export type AbsenceAction = 'change' | 'return' | 'interrupt' | 'correct' | 'cancel';

export const STATE_COLORS: Readonly<Record<AbsenceState, 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  reported: 'warning',
  confirmed: 'success',
  cancelled: 'neutral',
  dismissed: 'neutral',
};

/** The category a row may show: the full one for a reader of health types, else the shown one. */
export const categoryOf = (row: Pick<AbsenceRow, 'category' | 'shownCategory'>): AbsenceCategory | null => row.category ?? row.shownCategory;

/** The type a row may show, or `null` for "dates only". */
export const typeOf = (row: Pick<AbsenceRow, 'type' | 'shownType'>): TypeName | null => row.type ?? row.shownType;

/** Today as a local date in the viewer's zone, to tell a retroactive write before asking the server. */
export function localToday(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
