/**
 * The response shapes of the request routes under `/api/huvela/ui/time-off/`, mirrored for the
 * client (never imported from `server/`).
 */
import type { TypeBalanceView, Unit } from '../entitlements/types';
import type { TypeName } from '../types';

export type DayPart = 'full' | 'first_half' | 'second_half' | 'interval';
export type RequestState = 'draft' | 'pending' | 'returned' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled';
export type RequestKind = 'request' | 'notice' | 'proposal' | 'amendment' | 'cancellation';
export type Phase = 'scheduled' | 'in_progress' | 'taken';
export type Lens = 'self' | 'team' | 'hr';

export interface RequestableType {
  readonly code: string;
  readonly name: TypeName;
  readonly category: string;
  readonly unit: Unit;
  readonly mode: 'request' | 'notice';
  readonly partialDays: boolean;
  readonly evidence: 'none' | 'optional' | 'required';
}

export interface AbsenceItem {
  readonly absenceId: string;
  readonly type: TypeName | null;
  readonly from: string;
  readonly to: string;
  readonly coverage: 'full_day' | 'partial';
  readonly dayPart: DayPart;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly state: 'reported' | 'confirmed';
}

export interface RequestSummary {
  readonly id: string;
  readonly number: string;
  readonly kind: RequestKind;
  readonly state: RequestState;
  readonly phase: Phase | null;
  readonly type: TypeName | null;
  readonly from: string;
  readonly to: string;
  readonly quantity: string;
  readonly unit: Unit;
  readonly quantityAssumed: boolean;
  readonly requestedBy: 'self' | 'manager' | 'hr';
  readonly version: number;
}

export interface MyRelationshipTimeOff {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly balances: readonly TypeBalanceView[];
  readonly types: readonly RequestableType[];
  readonly upcoming: readonly AbsenceItem[];
  readonly past: readonly AbsenceItem[];
  readonly requests: readonly RequestSummary[];
}

export interface MyTimeOffView {
  readonly linked: boolean;
  readonly today: string;
  readonly relationships: readonly MyRelationshipTimeOff[];
}

export interface CoverageEntry {
  readonly relationshipId: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly kind: 'away' | 'pending';
}

export interface RequestPreview {
  readonly problemKey: string | null;
  readonly problemParams: Readonly<Record<string, string | number>>;
  readonly quantity: string | null;
  readonly unit: Unit | null;
  readonly assumed: boolean;
  readonly mode: 'request' | 'notice' | null;
  readonly balance: 'ok' | 'negative' | 'shortfall' | 'no_entitlement' | null;
  readonly availableBefore: string | null;
  readonly availableAfter: string | null;
  readonly coverage: readonly CoverageEntry[];
}

export interface TrailDecision {
  readonly id: string;
  readonly outcome: string;
  readonly comment: string | null;
  readonly actor: { readonly name: string | null };
  readonly decidedAt: string;
}

export interface CaseTrail {
  readonly id: string;
  readonly state: string;
  readonly decisions: readonly TrailDecision[];
}

export interface RequestPeriodView {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly dayPart: DayPart;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly quantity: string;
}

export interface RequestDetailView extends RequestSummary {
  readonly relationshipId: string;
  readonly personName: string | null;
  readonly note: string | null;
  readonly fulfilment: 'done' | 'awaiting_programming' | 'awaiting_acceptance' | null;
  readonly periods: readonly RequestPeriodView[];
  readonly trail: CaseTrail | null;
  readonly caseId: string | null;
  readonly endReason: string | null;
  readonly actions: { readonly edit: boolean; readonly submit: boolean; readonly withdraw: boolean; readonly cancel: boolean };
  readonly coverage: readonly CoverageEntry[];
  readonly viewerIs: Lens;
}

export interface TeamMember {
  readonly relationshipId: string;
  readonly name: string;
}

export interface TeamAwayItem extends AbsenceItem {
  readonly relationshipId: string;
  readonly name: string;
}

export interface TeamRequestItem extends RequestSummary {
  readonly relationshipId: string;
  readonly name: string;
  readonly caseId: string | null;
}

export interface TeamTimeOffView {
  readonly hasReports: boolean;
  readonly from: string;
  readonly to: string;
  readonly today: string;
  readonly members: readonly TeamMember[];
  readonly away: readonly TeamAwayItem[];
  readonly pending: readonly TeamRequestItem[];
}

/** What the request form sends. */
export interface PeriodInput {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly dayPart: DayPart;
  readonly startTime?: string | null;
  readonly endTime?: string | null;
}

export interface RequestBody {
  readonly relationshipId?: string | null;
  readonly absenceTypeCode: string;
  readonly periods: readonly PeriodInput[];
  readonly note?: string | null;
}

export interface RequestResult {
  readonly id: string;
  readonly number: string;
  readonly state: RequestState;
  readonly version: number;
}
