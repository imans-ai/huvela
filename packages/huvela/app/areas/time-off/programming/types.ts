/**
 * The response types of the group's routes, mirrored from the server views (client code never
 * imports server types, ADR 0010). Dates are `YYYY-MM-DD` strings.
 */
export type Lens = 'self' | 'team' | 'hr';

export type CheckLevel = 'error' | 'exception' | 'warning' | 'needs_review';

export type WorkerChoice = 'split' | 'cash_out' | 'short_notice';

export type RiskBucket = 'to_program' | 'notice_due' | 'expiring' | 'overdue' | 'cash_out_window_open';

export type ProgrammingState
  = | 'draft'
    | 'pending'
    | 'returned'
    | 'awaiting_programming'
    | 'awaiting_acceptance'
    | 'confirmed'
    | 'rejected'
    | 'withdrawn'
    | 'cancelled';

export type LotState = 'accruing' | 'vested' | 'forfeited' | 'expired' | 'closed' | 'needs_review';

export interface ProgrammingIssue {
  readonly code: string;
  readonly level: CheckLevel;
  readonly periodIndex: number | null;
  readonly params: Readonly<Record<string, string | number>>;
  readonly reference: string;
  readonly missingFact?: string;
}

export interface RiskReading {
  readonly bucket: RiskBucket | null;
  readonly latestStart: string | null;
  readonly latestNotice: string | null;
  readonly overdueSince: string | null;
  readonly nextAlertOn: string | null;
}

export interface LotRow {
  readonly id: string;
  readonly regimeCode: string;
  readonly sequence: number;
  readonly earnFrom: string;
  readonly earnTo: string;
  readonly availableFrom: string;
  readonly useBy: string | null;
  readonly state: LotState;
  readonly stateReason: string | null;
  readonly earned: number;
  readonly taken: number;
  readonly scheduled: number;
  readonly sold: number;
  readonly reserved: number;
  readonly available: number;
  readonly risk: RiskReading;
  readonly cashOut: { readonly maxDays: number; readonly requestBy: string | null } | null;
  readonly basis: readonly { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }[];
}

export interface PeriodRow {
  readonly sequence: number;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly days: number;
  readonly lateDays: number;
  readonly payBy: string;
  readonly absenceId: string | null;
}

export interface StudentFacts {
  readonly underAge: boolean;
  readonly schoolHolidays: readonly { readonly from: string; readonly to: string }[] | null;
}

export interface ProgrammingRow {
  readonly id: string;
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly lotId: string | null;
  readonly lotSequence: number | null;
  readonly regimeCode: string;
  readonly door: 'proposal' | 'employer';
  readonly state: ProgrammingState;
  readonly soldDays: number;
  readonly soldWithPeriod: number;
  readonly thirteenthAdvance: boolean;
  readonly student: StudentFacts | null;
  readonly noticeOn: string | null;
  readonly note: string | null;
  readonly onBehalf: boolean;
  readonly periods: readonly PeriodRow[];
  readonly issues: readonly ProgrammingIssue[];
  readonly acceptances: readonly WorkerChoice[];
  readonly approvalCaseId: string | null;
  readonly choicesAcceptanceId: string | null;
  readonly noticeDocumentId: string | null;
  readonly noticeAcceptanceId: string | null;
  readonly version: number;
}

export interface ProgrammingDetail extends ProgrammingRow {
  readonly exceptions: readonly { readonly code: string; readonly level: string; readonly periodIndex: number | null; readonly reason: string; readonly decidedAt: string }[];
  readonly choicesAcceptance: { readonly state: string; readonly acceptedAt: string | null } | null;
  readonly noticeAcknowledgement: { readonly state: string; readonly acceptedAt: string | null } | null;
  readonly pins: readonly { readonly key: string; readonly version: string; readonly release: string }[];
}

export interface ElectionRow {
  readonly id: string;
  readonly year: number;
  readonly requestedOn: string;
  readonly state: 'requested' | 'withdrawn';
  readonly version: number;
}

export type VacationOf
  = | {
    readonly status: 'supported';
    readonly relationshipId: string;
    readonly asOf: string;
    readonly noticeDays: number;
    readonly lots: readonly LotRow[];
    readonly programmings: readonly ProgrammingRow[];
    readonly election: ElectionRow | null;
    readonly electionWindow: { readonly open: boolean; readonly from: string; readonly to: string; readonly reference: string } | null;
  }
  | { readonly status: 'unsupported'; readonly relationshipId: string };

export interface MyVacation {
  readonly linked: boolean;
  readonly relationships: readonly VacationOf[];
}

export interface RiskItem {
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly lotId: string;
  readonly sequence: number;
  readonly bucket: RiskBucket;
  readonly useBy: string | null;
  readonly latestStart: string | null;
  readonly latestNotice: string | null;
  readonly overdueSince: string | null;
  readonly unprogrammedDays: number;
  readonly cashOutRequestBy: string | null;
}

export interface RisksView {
  readonly asOf: string | null;
  readonly items: readonly RiskItem[];
  readonly counts: Readonly<Record<RiskBucket, number>>;
}

export interface BoardRow {
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly legalEntityId: string;
  readonly lots: readonly LotRow[];
  readonly periods: readonly (PeriodRow & { readonly programmingId: string; readonly state: ProgrammingState; readonly lotId: string | null })[];
  readonly otherAbsences: readonly { readonly from: string; readonly to: string }[];
}

export interface BoardView {
  readonly from: string;
  readonly to: string;
  readonly rows: readonly BoardRow[];
  readonly canProgram: boolean;
}

export interface Worklist {
  readonly toProgram: readonly ProgrammingRow[];
  readonly awaitingAcceptance: readonly ProgrammingRow[];
  readonly noticeToIssue: readonly ProgrammingRow[];
  readonly pending: readonly ProgrammingRow[];
}

export type ProgrammingReview
  = | {
    readonly status: 'reviewed';
    readonly issues: readonly ProgrammingIssue[];
    readonly acceptances: readonly WorkerChoice[];
    readonly periods: readonly { readonly startsOn: string; readonly endsOn: string; readonly days: number; readonly lateDays: number; readonly payBy: string }[];
    readonly notice: { readonly days: number; readonly latestOn: string };
    readonly cashOut: { readonly maxDays: number; readonly requestBy: string | null };
  }
  | { readonly status: 'unsupported'; readonly reasonKey: string }
  | { readonly status: 'stale_dataset'; readonly key: string; readonly coverageUntil: string };

export interface ProgrammingResult {
  readonly id: string;
  readonly state: ProgrammingState;
  readonly version: number;
  readonly issues: readonly ProgrammingIssue[];
  readonly acceptances: readonly WorkerChoice[];
}
