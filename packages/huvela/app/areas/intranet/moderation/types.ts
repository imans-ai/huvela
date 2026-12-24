/**
 * The shapes the moderation routes answer, mirrored for the client (ADR 0010: client code never
 * imports server types). Kept in step with `server/areas/intranet/moderation/`.
 */
import type { PersonLabel } from '../publications/types';
import type { TargetKind } from '../interactions/types';
import type { ReadLinkView } from '../publications/attachments';

export type ReportTarget = { readonly kind: TargetKind | 'attachment'; readonly id: string };

export const REPORT_REASONS = ['offensive', 'harassment', 'my_image', 'private_matter', 'confidential', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const FIRST_OUTCOMES = ['dismiss', 'hide', 'remove', 'lock_comments'] as const;
export const APPEAL_OUTCOMES = ['uphold', 'reverse'] as const;
export type Outcome = (typeof FIRST_OUTCOMES)[number] | (typeof APPEAL_OUTCOMES)[number];

export const RESTRICTION_REASONS = ['repeated_offence', 'harassment', 'spam', 'other'] as const;
export type RestrictionReason = (typeof RESTRICTION_REASONS)[number];

export type CaseState = 'open' | 'decided' | 'appealed' | 'closed';
export type HoldReason = 'threshold' | 'immediate' | 'word_list';
export type QueueFilter = 'pending' | 'decided';

export interface EthicsChannelState {
  readonly receiving: boolean;
  readonly address: string | null;
}

export interface ReportResult {
  readonly caseId: string;
  readonly hidden: boolean;
  readonly ethics: { readonly channel: EthicsChannelState | null } | null;
}

export interface QueueItem {
  readonly id: string;
  readonly target: ReportTarget & { readonly publicationId: string; readonly publicationKind: string };
  readonly space: { readonly id: string; readonly name: string; readonly builtIn: boolean };
  readonly excerpt: string;
  readonly author: PersonLabel | null;
  readonly state: CaseState;
  readonly heldBy: HoldReason | null;
  readonly urgent: boolean;
  readonly reports: number;
  readonly reasons: readonly ReportReason[];
  readonly outcome: Outcome | null;
  readonly openedAt: string;
  readonly appealedAt: string | null;
  readonly version: number;
}

export interface RestrictionView {
  readonly id: string;
  readonly person: PersonLabel;
  readonly space: { readonly id: string; readonly name: string } | null;
  readonly reason: RestrictionReason;
  readonly note: string | null;
  readonly state: 'proposed' | 'active' | 'ended';
  readonly inForce: boolean;
  readonly days: number;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly endedAt: string | null;
  readonly caseId: string | null;
  readonly canConfirm: boolean;
  readonly version: number;
}

export interface QueueView {
  readonly items: readonly QueueItem[];
  readonly restrictions: readonly RestrictionView[];
}

export interface CaseView extends QueueItem {
  readonly text: string;
  readonly attachmentLink: ReadLinkView | null;
  readonly reportsMade: readonly { readonly reporter: PersonLabel; readonly reason: ReportReason; readonly note: string | null; readonly shareWithEthics: boolean; readonly reportedAt: string }[];
  readonly decisions: readonly { readonly stage: 'first' | 'appeal'; readonly outcome: Outcome; readonly reason: string | null; readonly decidedBy: string | null; readonly decidedAt: string }[];
  readonly outcomeReason: string | null;
  readonly appealText: string | null;
  readonly handover: { readonly at: string; readonly reporterShared: boolean } | null;
  readonly ethics: EthicsChannelState | null;
  readonly ethicsSuggested: boolean;
  readonly outcomes: readonly Outcome[];
  readonly blocked: string | null;
  readonly restrictions: readonly RestrictionView[];
}

export interface AuthorCaseView {
  readonly caseId: string;
  readonly state: CaseState;
  readonly outcome: Outcome | null;
  readonly reason: string | null;
  readonly canAppeal: boolean;
  readonly appealed: boolean;
  readonly version: number;
}
