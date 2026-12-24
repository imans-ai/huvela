/**
 * The shapes the `relationships/chains` routes answer with, as the client reads them, and the pure
 * helpers its section and forms share. No Nuxt, no Vue runtime.
 */
import type { Finding, RelationshipKind } from '../core/types';

/** The contribution ids, the same as the server halves'. */
export const CHAIN_SECTION = 'relationships-chains.chain';
export const LEAVING_WORKLIST = 'relationships-chains.leaving';
export const SUCCESSION_FILTER = 'relationships-chains.succession';
export const LEAVING_REPORTS_CARD = 'people.leaving-reports';

export const SUCCESSION_KINDS = ['rehire', 'group_transfer', 'succession', 'conversion'] as const;
export type SuccessionKind = (typeof SUCCESSION_KINDS)[number];
/** What the successor form offers: a group transfer goes through the transfer form, which ends the origin too. */
export const SUCCESSOR_FORM_KINDS = ['rehire', 'conversion', 'succession'] as const;
export type SuccessorFormKind = (typeof SUCCESSOR_FORM_KINDS)[number];

export type MovementState = 'draft' | 'pending' | 'authorized' | 'applied' | 'rejected' | 'withdrawn' | 'cancelled' | 'stale';
export type RecordState = 'draft' | 'confirmed' | 'cancelled';

export interface EndingEntry {
  readonly movementId: string;
  readonly type: 'termination' | 'reinstatement';
  readonly state: MovementState;
  readonly lastDay: string | null;
  readonly effectiveDate: string;
  readonly reasonCode: string | null;
  readonly approvalCaseId: string | null;
  readonly transfer: boolean;
  /** The Movement's version, for the engine's withdraw, submit and cancel. */
  readonly version: number;
}

export interface ChainChapter {
  readonly relationshipId: string;
  readonly legalEntity: { readonly id: string; readonly name: string; readonly country: string };
  readonly kind: RelationshipKind;
  readonly recordState: RecordState;
  readonly registrationNumber: string | null;
  readonly start: string;
  readonly end: string | null;
  readonly predecessor: { readonly relationshipId: string | null; readonly external: string | null; readonly successionKind: SuccessionKind } | null;
  readonly successor: { readonly relationshipId: string; readonly successionKind: SuccessionKind; readonly recordState: RecordState } | null;
  readonly recognisedServiceFrom: string | null;
  readonly endings: readonly EndingEntry[];
  readonly actions: {
    readonly terminate: boolean;
    readonly cancelTermination: string | null;
    readonly reinstate: boolean;
    readonly withdraw: string | null;
    readonly withdrawTransfer: string | null;
    readonly resubmit: string | null;
    readonly succeed: boolean;
    readonly transfer: boolean;
    readonly correctChain: boolean;
  };
  readonly version: number;
}

export interface ChainView {
  readonly personId: string;
  readonly today: string;
  readonly chapters: readonly ChainChapter[];
  readonly formerWorker: boolean;
}

export interface EndingView {
  readonly movementId: string;
  readonly state: MovementState;
  readonly lastDay: string | null;
  readonly findings: readonly Finding[];
  readonly relationshipVersion: number;
}

export interface EndingOptions {
  readonly reasons: readonly { readonly code: string; readonly labelKey: string | null; readonly labels: Readonly<Record<string, string>> }[];
}

export interface TransferPreview {
  readonly lastDay: string;
  readonly proposed: Readonly<Record<string, unknown>>;
  readonly copied: readonly string[];
  readonly notCopied: readonly string[];
  readonly sameCountry: boolean;
}

export interface TransferView {
  readonly terminationMovementId: string;
  readonly destinationRelationshipId: string;
  readonly approvalCaseId: string | null;
  readonly copied: readonly string[];
  readonly findings: readonly Finding[];
  readonly originVersion: number;
}

export interface SuccessorResult {
  readonly relationship: { readonly id: string; readonly version: number };
  readonly movementId: string;
  readonly findings: readonly Finding[];
  readonly chain: { readonly successionKind: SuccessionKind; readonly recognisedServiceFrom: string | null };
}

export interface FormerWorker {
  readonly personId: string;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly kind: RelationshipKind;
  readonly end: string;
}

export interface LeavingReport {
  readonly relationshipId: string;
  readonly name: string;
  readonly lastDay: string;
}

/** An action of the chain section on one relationship. */
export type EndingAction = 'terminate' | 'reinstate' | 'cancel' | 'withdraw' | 'withdraw_transfer' | 'resubmit';

/** The termination still in force or ahead (applied, not cancelled), if any. */
export function appliedTermination(chapter: ChainChapter): EndingEntry | null {
  return chapter.endings.find(entry => entry.type === 'termination' && entry.state === 'applied' && entry.lastDay === chapter.end) ?? null;
}

/** The termination or reinstatement waiting for a decision (or returned, or stale), if any. */
export function openEnding(chapter: ChainChapter): EndingEntry | null {
  return chapter.endings.find(entry => entry.state === 'pending' || entry.state === 'draft' || entry.state === 'stale') ?? null;
}

/** The label of a reason: what the Organization wrote in the reader's locale, else the system label, else the code. */
export function reasonLabel(reason: EndingOptions['reasons'][number], locale: string, t: (key: string) => string): string {
  return reason.labels[locale] ?? (reason.labelKey ? t(reason.labelKey) : reason.code);
}

/** The cards a Home card received, whatever the server sent. */
export function reportsOf(value: unknown): LeavingReport[] {
  const reports = typeof value === 'object' && value !== null ? (value as { reports?: unknown }).reports : null;
  return Array.isArray(reports) ? reports.filter((item): item is LeavingReport => typeof item === 'object' && item !== null && 'relationshipId' in item) : [];
}
