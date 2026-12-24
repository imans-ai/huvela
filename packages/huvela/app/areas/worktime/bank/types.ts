/** The response shapes of the `bank` group's routes, as the client reads them. */
export interface LotView {
  readonly id: string;
  readonly earnedOn: string;
  readonly expiresOn: string;
  readonly creditedSeconds: number;
  readonly remainingSeconds: number;
  readonly expired: boolean;
  readonly needsReview: boolean;
}

export interface EntryView {
  readonly id: string;
  readonly kind: string;
  readonly direction: 'in' | 'out';
  readonly seconds: number;
  readonly postedOn: string;
  readonly note: string | null;
}

export interface BankView {
  readonly relationshipId: string;
  readonly date: string;
  readonly enrolment: { readonly planName: string | null; readonly modality: string | null; readonly negativeMaxSeconds: number } | null;
  readonly posted: { readonly balanceSeconds: number; readonly debtSeconds: number; readonly lots: readonly LotView[] };
  readonly reservations: readonly { readonly id: string; readonly startsOn: string; readonly endsOn: string; readonly seconds: number; readonly state: string }[];
  readonly projection: { readonly from: string | null; readonly to: string | null; readonly creditSeconds: number; readonly debitSeconds: number };
  readonly availableSeconds: number;
  readonly nextExpiry: string | null;
  readonly entries: readonly EntryView[];
}

export interface OverviewRow {
  readonly relationshipId: string;
  readonly name: string | null;
  readonly balanceSeconds: number;
  readonly expiringSeconds: number;
  readonly nextExpiry: string | null;
  readonly needsReview: boolean;
}

export interface PlanView {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly versions: readonly { readonly number: number; readonly effectiveFrom: string; readonly modality: string; readonly windowMonths: number; readonly creditFactor: string }[];
}

/** Seconds as `h:mm`, signed. */
export function hoursMinutes(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const minutes = Math.floor(Math.abs(seconds) / 60);
  return `${sign}${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
