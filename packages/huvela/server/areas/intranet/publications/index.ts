/**
 * Operation group `publications` of the `intranet` area, server side (ADR 0140, ADR 0141, ADR
 * 0143), re-exported by the area's entry point. Announcements and posts with their images and
 * files; no direct messages and no secret communities.
 *
 * - Issuers: `saveIssuer`, `endIssuer`, `issuers` (those the actor speaks for).
 * - Announcements: `saveAnnouncement`, `submitForReview`, `publish(ctx, { id, at?, acknowledged })`,
 *   `withdraw(ctx, { id, reason })`, `pin(ctx, { id, until | null })`.
 * - Reads: `publication(ctx, { id, locale? })` (a reader's view, through the visibility rule),
 *   `announcementDraft` (the editor's), `checkPublication(ctx, { id, at? })` (whom it addresses and
 *   its warnings), `planning(ctx, { from?, to? })`.
 * - Posts: `savePost(ctx, { id?, spaceId?, bodyHtml, locale?, mentions?, commentsOpen? })` in the
 *   Mural (made on first use) or a Space whose members post; `deleteOwn` and `restoreOwn` for a
 *   post or a comment (30 days); `composer(ctx, {})` (where the reader may post). A post is read
 *   through `publication` like an announcement, with its own state.
 * - Attachments: `attachments` on `saveAnnouncement` and `savePost` (and the interactions group's
 *   `comment`): images (JPEG, PNG, WebP) with the `display` and `thumb` renditions the browser
 *   made, and PDF files, as new uploads or current ones kept by their Document, with alternative
 *   text. Every view carries `attachments` with the image rendition it shows linked (a page of
 *   cards in one batched call); `attachmentLinks(ctx, { ids, rendition? })` serves downloads.
 *   `publicationAttachmentAccess` is the subject authorizer of `intranet_publication` that
 *   composition registers with `documents`. `checkPublication` warns `missing_alternative_text`.
 * - The Request Type `intranet.publication_review` (its effect binds the approved version), the
 *   events `intranet.publication.published.v1` and `intranet.publication.withdrawn.v1`, the
 *   mandatory notification `intranet.announcement_important`, the due work `intranet.publishScheduled`.
 *
 * Hidden: the one visibility rule (Actor Stage, Relationship Kind, Space access, lifecycle with
 * read-time expiry and the Official archive, moderation, the Audience matched now) behind every
 * read and every attachment link; the pixel and location checks of images and where their files are kept; Issuer authority through a Grant covering it, and the Space owner's authority by derivation;
 * versions that bind body and Audience; review rules, the version an approval binds and its restart
 * on a change; a schedule that waits for review; pins within 30 days, three per Space, important
 * only; language variants with a labelled fallback; the sanitized body; bylines for leavers and
 * people under a Visibility Restriction.
 */
export { saveIssuer, endIssuer, issuers } from './issuers';
export type { IssuerView, SaveIssuerInput } from './issuers';
export { PUBLICATION_REVIEW_TYPE, pin, publicationReviewType, publish, saveAnnouncement, submitForReview, withdraw } from './announcements';
export type { Authority, PublishInput, SaveAnnouncementInput, VariantInput } from './announcements';
export { announcementDraft, checkPublication, planning, publication } from './reads';
export type { AnnouncementDraftView, CheckPublicationView, PlanningItem, PlanningView, PublicationCard, PublicationView, PublishedVersion } from './reads';
export { importantAnnouncementType, publicationPublished, publicationWithdrawn, publishScheduledWork } from './signals';
export { composer, deleteOwn, restoreOwn, savePost } from './posts';
export type { ComposerView, OwnTargetInput, PostState, SavePostInput } from './posts';
export { registerPublications } from './registration';
export { CHANGE_KINDS, ISSUER_KINDS, LIFECYCLES, PRIORITIES, PUBLICATION_KINDS, STARTER_CATEGORIES, VARIANT_LOCALES } from './domain/model';
export type { ChangeKind, IssuerKind, Lifecycle, Priority, PublicationKind, VariantLocale } from './domain/model';
export { BUILT_IN_SPACE_KINDS, OFFICIAL_ARCHIVE_MONTHS, SPACE_KINDS, decideVisibility } from './domain/visibility';
export type { SpaceKind, Visibility, VisibilityReason } from './domain/visibility';
export { WARNING_CODES } from './domain/warnings';
export type { PublicationWarning, WarningCode } from './domain/warnings';
export { COMMUNICATOR_PROFILE, categoryCatalog, publicationAttachmentKind, publicationKind } from './kinds';
export { ATTACHMENT_CLASS, ATTACHMENT_TYPE, attachmentLinks } from './attachments';
export type { AttachmentInput, AttachmentLinksInput, AttachmentView } from './attachments';
export { publicationAttachmentAccess, publicationAttachmentDocumentAccess } from './attachment-access';
export { sensitiveTextTerms } from './sensitive-text';
export { ATTACHMENT_KINDS, ATTACHMENT_LIMITS } from './domain/attachments';
export type { AttachmentKind } from './domain/attachments';
export * as publicationsInputs from './inputs';
export { saveEvent } from '../events/commands';
export type { SaveEventInput } from '../events/commands';
