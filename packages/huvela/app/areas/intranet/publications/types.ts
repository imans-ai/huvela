/**
 * The shapes the Publications routes answer, mirrored for the client (ADR 0010: client code never
 * imports server types). Kept in step with `server/areas/intranet/publications/reads.ts`.
 */
import type { AnnouncementAsks, AsksInput, CardConfirmation, ReaderConfirmation } from '../announcements/types';
import type { PostState, ReactionSummary } from '../interactions/types';
import type { AuthorCaseView } from '../moderation/types';
import type { AttachmentInput, AttachmentView } from './attachments';

export const PRIORITIES = ['normal', 'important'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const VARIANT_LOCALES = ['pt-br', 'en', 'es'] as const;
export type VariantLocale = (typeof VARIANT_LOCALES)[number];

export const LIFECYCLES = ['draft', 'in_review', 'scheduled', 'published', 'archived'] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

export const ISSUER_KINDS = ['organization', 'legal_entity', 'establishment', 'unit'] as const;
export type IssuerKind = (typeof ISSUER_KINDS)[number];

export type StandingKind = 'current' | 'former' | 'restricted';

export interface PersonLabel {
  readonly personId: string;
  readonly name: string | null;
  readonly standing: StandingKind;
}

export interface PublicationCard {
  readonly id: string;
  readonly kind: 'post' | 'announcement' | 'event';
  readonly space: { readonly id: string; readonly name: string; readonly builtIn: boolean };
  readonly issuer: { readonly id: string; readonly name: string } | null;
  readonly byline: PersonLabel | null;
  readonly category: string;
  readonly priority: Priority;
  readonly title: string;
  readonly excerpt: string;
  readonly locale: string;
  readonly fallback: boolean;
  readonly publishedAt: string;
  readonly expiresAt: string | null;
  readonly pinned: boolean;
  readonly archived: boolean;
  readonly versionNumber: number;
  /** The reader's own Read Confirmation Request, with the notice it carries; `null` when not asked. */
  readonly confirmation: CardConfirmation | null;
  /** How many comments everyone sees. */
  readonly comments: number;
  readonly reactions: ReactionSummary;
  readonly commentsOpen: boolean;
  /** Held for review or hidden: shown to its author and moderators only. */
  readonly flagged: boolean;
  readonly boardEmployer?: boolean;
  readonly readOnlySpace?: boolean;
  /** Its images and files; each image links its thumbnail on a card, its display image on the full view. */
  readonly attachments: readonly AttachmentView[];
}

export interface PublishedVersion {
  readonly number: number;
  readonly changeKind: 'material' | 'minor';
  readonly changeNote: string | null;
  readonly createdAt: string;
}

export interface PublicationView extends PublicationCard {
  readonly canReportAttachments: boolean;
  readonly attachmentDecisions: readonly AuthorCaseView[];
  readonly bodyHtml: string;
  readonly authoritativeLocale: string;
  readonly locales: readonly string[];
  readonly versions: readonly PublishedVersion[];
  readonly canEdit: boolean;
  readonly askHr: { readonly href: string; readonly title: string | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> } } | null;
  /** The reader's own request, state and notice; `null` when not asked. */
  readonly readConfirmation: ReaderConfirmation | null;
  /** A common-area announcement has a printable notice. */
  readonly commonArea: boolean;
  /** A post's own state; `null` for an announcement. */
  readonly post: PostState | null;
  readonly version: number;
}

export interface IssuerView {
  readonly id: string;
  readonly kind: IssuerKind;
  readonly referenceId: string | null;
  readonly legalEntityId: string | null;
  readonly name: string;
  readonly reviewAll: boolean;
  readonly active: boolean;
  readonly version: number;
}

export interface VariantText {
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
}

export interface AnnouncementDraft {
  readonly id: string;
  readonly version: number;
  readonly space: { readonly id: string; readonly name: string; readonly builtIn: boolean; readonly kind: string };
  readonly issuer: IssuerView;
  readonly authority: 'communicator' | 'owner';
  readonly lifecycle: Lifecycle;
  readonly category: string;
  readonly priority: Priority;
  readonly authoritativeLocale: string;
  readonly variants: readonly VariantText[];
  readonly audienceVersion: string | null;
  readonly expiresAt: string | null;
  readonly scheduledAt: string | null;
  readonly publishedAt: string | null;
  readonly pinnedUntil: string | null;
  readonly commentsOpen: boolean;
  readonly currentNumber: number;
  readonly publishedNumber: number | null;
  readonly reviewRequired: boolean;
  readonly approved: boolean;
  readonly review: { readonly caseId: string; readonly state: string } | null;
  readonly withdrawnReason: string | null;
  readonly versions: readonly PublishedVersion[];
  /** What it asks of its readers; confirmation is fixed once it published. */
  readonly asks: AnnouncementAsks;
  readonly showsChildren: boolean;
  readonly imageAuthorization: { readonly reference: string | null; readonly documentId: string | null } | null;
  /** The current version's images and files, each image with its thumbnail linked. */
  readonly attachments: readonly AttachmentView[];
}

export const WARNING_CODES = [
  'audience_size',
  'outside_working_hours',
  'collision',
  'outside_space',
  'missing_variant',
  'fewer_than_three',
  'needs_policy_document',
  'missing_alternative_text',
] as const;
export type WarningCode = (typeof WARNING_CODES)[number];

export interface PublicationWarning {
  readonly code: WarningCode;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface PublicationCheck {
  readonly at: string;
  readonly addressed: number;
  readonly warnings: readonly PublicationWarning[];
  readonly reviewRequired: boolean;
  readonly approved: boolean;
}

export interface PlanningItem {
  readonly day?: string | null;
  readonly id: string;
  readonly title: string;
  readonly issuer: string;
  readonly space: { readonly id: string; readonly name: string; readonly builtIn: boolean };
  readonly lifecycle: Lifecycle;
  readonly priority: Priority;
  readonly at: string | null;
  readonly expiresAt: string | null;
  readonly audienceVersion: string | null;
  readonly collision: boolean;
}

export interface PlanningView {
  readonly from: string;
  readonly to: string;
  readonly items: readonly PlanningItem[];
}

/** What the editor sends to create or save an announcement. */
export interface AnnouncementInput extends AsksInput {
  readonly commentsOpen?: boolean;
  readonly spaceId?: string | null;
  readonly issuerId?: string | null;
  readonly category: string;
  readonly priority: Priority;
  readonly authoritativeLocale: string;
  readonly variants: readonly VariantText[];
  readonly audience?: unknown;
  readonly expiresAt?: string | null;
  readonly changeKind?: 'material' | 'minor' | null;
  readonly changeNote?: string | null;
  /** Its images and files in order; absent keeps the current ones. */
  readonly attachments?: readonly AttachmentInput[] | null;
  readonly showsChildren?: boolean;
  readonly showsIdentifiablePeople?: boolean;
  readonly imageAuthorization?: { readonly reference: string | null; readonly documentId: string | null } | null;
}
