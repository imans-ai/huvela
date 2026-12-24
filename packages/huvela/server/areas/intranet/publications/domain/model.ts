/**
 * The closed vocabularies of Publications and Issuers (ADR 0141, ADR 0142) and the pure rules over
 * them. No I/O: the group's commands and reads call these.
 *
 * `announcement`, `post` and `event` share the envelope and differ in their bodies.
 */

/** The three bodies a Publication may have. */
export const PUBLICATION_KINDS = ['post', 'announcement', 'event'] as const;
export type PublicationKind = (typeof PUBLICATION_KINDS)[number];

/**
 * A Publication's lifecycle: expiry is evaluated at read time from `expires_at`, and "withdrawn" is
 * `archived` with a reason.
 */
export const LIFECYCLES = ['draft', 'in_review', 'scheduled', 'published', 'archived'] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

/** A Publication's moderation state: every announcement stays `clear`. */
export const MODERATION_STATES = ['clear', 'held', 'hidden_under_review', 'removed'] as const;
export type ModerationState = (typeof MODERATION_STATES)[number];

/** An announcement's priority: `important` cannot be muted, gets the Home banner and may be pinned. */
export const PRIORITIES = ['normal', 'important'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** Whether comments are open on a Publication; announcements default to closed. */
export const COMMENT_POLICIES = ['open', 'closed'] as const;
export type CommentPolicy = (typeof COMMENT_POLICIES)[number];

/** Who posts in a Space other than the Company Space: its members, or its owners only. */
export const POSTING_RULES = ['members', 'owners'] as const;
export type PostingRule = (typeof POSTING_RULES)[number];

/** The category a Post is stored under: Posts have none of the announcement categories. */
export const POST_CATEGORY = 'post';

/**
 * What a new version of a published announcement means for its readers: `material` (the default) or
 * `minor` (a correction; readers see that versions exist).
 */
export const CHANGE_KINDS = ['material', 'minor'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** In whose name an announcement speaks: the Organization, a Legal Entity, an Establishment or a unit. */
export const ISSUER_KINDS = ['organization', 'legal_entity', 'establishment', 'unit'] as const;
export type IssuerKind = (typeof ISSUER_KINDS)[number];

/** The starter announcement categories, items of the `intranet.announcement_category` Catalog. */
export const STARTER_CATEGORIES = ['general', 'people', 'benefits', 'safety', 'operations', 'event'] as const;

/** The languages a variant may be written in: the interface languages. */
export const VARIANT_LOCALES = ['pt-br', 'en', 'es'] as const;
export type VariantLocale = (typeof VARIANT_LOCALES)[number];

export const isVariantLocale = (value: string): value is VariantLocale => (VARIANT_LOCALES as readonly string[]).includes(value);

/** The longest title and visible body text of a variant. */
export const TITLE_MAX = 160;
export const BODY_MAX = 20000;

/** How many characters of the body a feed card shows. */
export const EXCERPT_LENGTH = 280;

/** One language variant of a version's text. */
export interface VariantText {
  readonly locale: VariantLocale;
  readonly title: string;
  readonly bodyHtml: string;
}

/**
 * The variant a reader gets: the one in the reader's interface language, else the authoritative
 * one, labelled as a fallback. `null` only for a version without variants.
 */
export function pickVariant<V extends { readonly locale: string }>(
  variants: readonly V[],
  input: { readonly locale: string | null; readonly authoritative: string },
): { readonly variant: V; readonly fallback: boolean } | null {
  const wanted = input.locale?.toLowerCase() ?? null;
  const own = wanted === null ? undefined : variants.find(variant => variant.locale === wanted);
  if (own) return { variant: own, fallback: false };
  const authoritative = variants.find(variant => variant.locale === input.authoritative) ?? variants[0];
  if (!authoritative) return null;
  return { variant: authoritative, fallback: wanted !== null && authoritative.locale !== wanted };
}

/** The first `length` characters of a text, cut at a word where possible, with an ellipsis when cut. */
export function excerptOf(text: string, length = EXCERPT_LENGTH): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= length) return flat;
  const cut = flat.slice(0, length);
  const space = cut.lastIndexOf(' ');
  return `${(space > length * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * Whether an announcement passes review before it publishes: on by default for important,
 * confirmation-required and common-area ones (a minor correction of a confirmation-required one
 * included), and for every announcement of an Issuer whose setting extends review to all. A Space
 * owner's important announcement always does, and so does one that shows children.
 */
export function reviewRequired(input: { readonly priority: Priority; readonly issuerReviewsAll: boolean; readonly confirmationRequired?: boolean; readonly commonArea?: boolean; readonly showsChildren?: boolean }): boolean {
  return input.priority === 'important' || input.issuerReviewsAll || input.confirmationRequired === true || input.commonArea === true || input.showsChildren === true;
}
