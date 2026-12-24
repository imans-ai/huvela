/**
 * The response shapes of the Collective Absence routes, as the screens read them (mirroring
 * `server/areas/time-off/programming/collective`; client code imports no server code).
 */
import type { Formality } from '../../formalities';

export type CollectiveScope = 'legal_entity' | 'establishments' | 'units';
export type CollectiveState = 'draft' | 'pending' | 'approved' | 'applied' | 'rejected' | 'cancelled';
export type MemberOutcome = 'include' | 'exclude' | 'included' | 'excluded' | 'failed';
export type CollectiveIssueLevel = 'error' | 'exception' | 'warning' | 'needs_review';

export interface DatedPeriod {
  readonly startsOn: string;
  /** Last day, inclusive. */
  readonly endsOn: string;
}

export interface CollectiveScopeItem {
  readonly id: string;
  readonly name: string | null;
}

export interface CollectiveSummary {
  readonly id: string;
  readonly legalEntityId: string;
  readonly name: string;
  readonly typeCode: string;
  readonly typeLabelKey: string | null;
  readonly typeLabels: Readonly<Record<string, string>>;
  readonly scopeKind: CollectiveScope;
  readonly scope: readonly CollectiveScopeItem[];
  readonly state: CollectiveState;
  readonly periods: readonly DatedPeriod[];
  readonly counts: { readonly included: number; readonly excluded: number; readonly failed: number } | null;
  readonly version: number;
}

export interface CollectiveIssue {
  readonly code: string;
  readonly level: CollectiveIssueLevel;
  readonly params: Readonly<Record<string, string | number>>;
  readonly reference: string;
}

export interface CollectiveMember {
  readonly relationshipId: string;
  readonly personId: string;
  readonly personName: string | null;
  readonly outcome: MemberOutcome;
  /** Copy key of why the member is out or failed. */
  readonly reason: string | null;
  readonly proportional: boolean;
  readonly entitledDays: string | null;
  readonly days: number | null;
  readonly paidLeaveDays: number;
  /** Copy keys. */
  readonly warnings: readonly string[];
  readonly periods: readonly DatedPeriod[];
}

export interface CollectiveDetail extends CollectiveSummary {
  readonly note: string | null;
  readonly issues: readonly CollectiveIssue[];
  readonly pack: string | null;
  readonly staleDataset: { readonly key: string; readonly coverageUntil: string } | null;
  readonly approvalCaseId: string | null;
  readonly members: readonly CollectiveMember[];
  readonly hiddenMembers: number;
  readonly preview: boolean;
  readonly recordsOnly: boolean;
  readonly formalities: readonly Formality[];
  readonly cancelReason: string | null;
  readonly can: { readonly edit: boolean; readonly submit: boolean; readonly apply: boolean; readonly cancel: boolean };
}

export interface CollectiveResult {
  readonly id: string;
  readonly state: CollectiveState;
  readonly version: number;
}

export interface ApplyResult extends CollectiveResult {
  readonly included: number;
  readonly excluded: number;
  readonly failed: number;
}

export interface CollectiveBody {
  readonly id: string | null;
  readonly legalEntityId: string;
  readonly scopeKind: CollectiveScope;
  readonly scopeIds: readonly string[];
  readonly name: string;
  readonly typeCode: string;
  readonly periods: readonly DatedPeriod[];
  readonly note: string | null;
}
