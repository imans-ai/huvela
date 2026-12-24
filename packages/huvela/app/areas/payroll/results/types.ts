/**
 * The shapes the result screens read, mirroring the `results` group's views (client code imports
 * no server code, not even types).
 */
export const STATEMENT_KINDS = ['payslip', 'thirteenth_statement', 'vacation_receipt', 'termination_statement', 'income_statement', 'payment_receipt'] as const;
export type StatementKind = (typeof STATEMENT_KINDS)[number];
export type ResultState = 'received' | 'accepted' | 'superseded';
export type MatchState = 'proposed' | 'confirmed' | 'quarantined' | 'dismissed';
export type VarianceKind = 'missing' | 'quantity_differs' | 'amount_differs' | 'unexpected';
export type VarianceResolution = 'accepted_from_processor' | 'sent_back';
export type AcceptanceBlocker = 'quarantine_pending' | 'matches_unconfirmed' | 'variances_open' | 'variances_sent_back';
export type MatchAction = 'confirm' | 'assign' | 'quarantine' | 'dismiss';

export interface ComparedValues {
  readonly elementCode: string | null;
  readonly processorCode: string | null;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly amount: string | null;
  readonly currency: string | null;
}

export interface MatchRow {
  readonly id: string;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly kind: StatementKind;
  readonly state: MatchState;
  /** `no_match`, `ambiguous` or `sent_to_quarantine` for a quarantined file; the person's reason for a dismissed one. */
  readonly reason: string | null;
  readonly basis: { readonly rule: 'registration_number_in_file_name' | 'assigned_by_person' | 'none'; readonly registrationNumber: string | null };
  readonly relationshipId: string | null;
  readonly personName: string | null;
  readonly restricted: boolean;
  readonly cleared: boolean;
  readonly version: number;
}

export interface VarianceRow {
  readonly id: string;
  readonly kind: VarianceKind;
  readonly relationshipId: string | null;
  readonly personName: string | null;
  readonly restricted: boolean;
  readonly resolution: VarianceResolution | null;
  readonly reason: string | null;
  readonly decidedBy: string | null;
  readonly version: number;
  readonly comparison?: { readonly sent: ComparedValues | null; readonly returned: ComparedValues | null; readonly issue?: 'deduction_without_authorisation' | 'control_totals' };
  readonly mustReplace?: boolean;
}

export interface ResultVersion {
  readonly id: string;
  readonly number: number;
  readonly level: number;
  readonly state: ResultState;
  readonly receivedAt: string;
  readonly receivedBy: string;
  readonly onBehalfOf: string | null;
  readonly note: string | null;
  readonly acceptedAt: string | null;
  readonly matches: readonly MatchRow[];
  readonly variances: readonly VarianceRow[];
  readonly blockers: readonly AcceptanceBlocker[];
  readonly amountComparison: 'unavailable' | 'structured';
}

export interface HeldFile {
  readonly name: string;
  readonly content: string;
}
