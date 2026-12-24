/**
 * Official announcements (ADR 0141, ADR 0142), with their images and files.
 *
 * - Who: in the Company Space, a communicator (`huvela.intranet.announce` with a Grant covering the
 *   Issuer); in a Rule-bound Space, also its owner (the Unit Head of the bound unit, by derivation)
 *   holding `huvela.intranet.post`, in the unit's name. The acting Person is always recorded.
 * - `saveAnnouncement`: creates a draft, or edits one (send its version). A save that changes the
 *   content (category, priority, Audience, language variants) adds an immutable version; one that
 *   changes only the expiry or the comment policy does not. An Issuer of a Legal Entity or an
 *   Establishment defaults the Audience to that Legal Entity.
 * - `submitForReview`: opens the `intranet.publication_review` case for the current version. Review
 *   is required for important announcements and every announcement of an Issuer that reviews all;
 *   one other communicator covering the Issuer decides, never the author. Approval binds the
 *   version; a change of content restarts the case.
 * - `publish(ctx, { id, at?, acknowledged })`: validates, checks the approved version, and either
 *   publishes now or schedules (`intranet.publishScheduled`). A schedule that arrives while review
 *   is pending does not publish. Every warning of `checkPublication` must be acknowledged by code.
 *   Publishing again releases the current version of a published announcement.
 * - `withdraw(ctx, { id, reason })`: archives it with the reason; `pin(ctx, { id, until | null })`.
 * - What an announcement asks of its readers (a Read Confirmation, the common-area flag, a linked
 *   Policy Document) is saved with it and owned by the Announcements group: a change of it is a
 *   change of content, confirmation-required and common-area announcements always pass review, and
 *   a version that reaches readers stores the Read Confirmation Requests there.
 */
import { and, eq, gt, ne } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { OPEN_CASE_STATES, type Resolution, cancelCase, caseState, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineAudience } from '../../../kernel/audience';
import { catalogItems } from '../../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish as publishEvent } from '../../../kernel/outbox';
import { relationshipFacts } from '../../../kernel/people-port';
import { cancel, schedule } from '../../../kernel/scheduler';
import { Instant } from '../../../kernel/time';
import { ensureCompanySpace, findSpace, ownsSpace, ensureWelcomeSpace } from '../spaces/spaces';
import { type AttachmentInput, attachmentLegalEntity, attachmentsOfVersion, planAttachments, writeAttachments } from './attachments';
import { type Content, addVersion, cleanVariants, findVersion, sameContent, variantsOf } from './content';
import { type ChangeKind, type Priority, reviewRequired } from './domain/model';
import { MAX_PINS_PER_SPACE, checkPin, checkTiming, pinActive } from './domain/timing';
import { unacknowledged } from './domain/warnings';
import { noAuthority, noPermission, notFound, refuse } from './errors';
import { type ImageAuthorization, imagePolicyFor, trackChildImages } from './image-policy';
import { boardRules, isRepresentative } from '../spaces/boards';
import { type IssuerRow, coversIssuer, findIssuer, unitIssuer } from './issuers';
import {
  COMMUNICATOR_PROFILE, FALLBACK_REVIEWER_PROFILE, INTRANET_ANNOUNCE, INTRANET_POST, OFFICIAL_RETENTION, categoryCatalog, editorPage, intranetToday, publicationKind,
} from './kinds';
import { reachOf } from './reach';
import { intranetPublication } from './schema';
import { importantAnnouncementType, publicationPublished, publicationWithdrawn, publishScheduledWork } from './signals';
import { type PublicationRow, type SpaceRow, canSee, subjectOf } from './visibility';
import { warningsOf } from './checks';
import { refuseConfirmation } from '../announcements/errors';
import { confirmationBlock, onRelease, onWithdrawn } from '../announcements/requests';
import { type AnnouncementAsks, type AsksInput, NO_ASKS, asksOf, nextAsks, sameAsks, writeAsks } from '../announcements/settings';

export const PUBLICATION_REVIEW_TYPE = 'intranet.publication_review';

// ---------------------------------------------------------------------------------------------
// Finding and authority

export async function findPublication(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PublicationRow> {
  const query = ctx.tx.select().from(intranetPublication).where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row || row.kind !== 'announcement') throw notFound('publication');
  return row;
}

/** How the actor may author in a Space: as a communicator for the Issuer, or as the Space's owner. */
export type Authority = 'communicator' | 'owner';

/** The actor's authority to author for this Issuer in this Space, or `null`. */
export async function authorityOver(ctx: OperationContext, space: SpaceRow, issuer: IssuerRow): Promise<Authority | null> {
  if (space.kind === 'representatives_board') {
    if (space.state !== 'active') return null;
    const { board, body } = await boardRules(ctx, space.id);
    if (issuer.legalEntityId !== board.legalEntityId) return null;
    if (ctx.can(INTRANET_POST) && await isRepresentative(ctx, space, await linkedPersonOf(ctx))) return 'owner';
    return body?.employerMayPost && await coversIssuer(ctx, issuer) ? 'communicator' : null;
  }
  if (await coversIssuer(ctx, issuer)) return 'communicator';
  if (space.kind === 'rule_bound' && ctx.can(INTRANET_POST) && issuer.kind === 'unit' && issuer.referenceId === space.boundUnitId
    && await ownsSpace(ctx, space, await linkedPersonOf(ctx))) return 'owner';
  return null;
}

async function requireAuthority(ctx: OperationContext, space: SpaceRow, issuer: IssuerRow): Promise<Authority> {
  if (!ctx.can(INTRANET_ANNOUNCE) && !ctx.can(INTRANET_POST)) throw noPermission(INTRANET_ANNOUNCE);
  const authority = await authorityOver(ctx, space, issuer);
  if (authority) return authority;
  if (space.kind === 'company' && !ctx.can(INTRANET_ANNOUNCE)) throw noPermission(INTRANET_ANNOUNCE);
  throw noAuthority(space.kind === 'company' ? 'issuer_not_covered' : 'not_space_owner');
}

/** The Space, the Issuer and the actor's authority over an existing announcement. */
export async function authorityFor(ctx: OperationContext, row: PublicationRow): Promise<{ space: SpaceRow; issuer: IssuerRow; authority: Authority }> {
  const space = await findSpace(ctx, row.spaceId);
  const issuer = await findIssuer(ctx, row.issuerId!);
  const authority = await requireAuthority(ctx, space, issuer);
  if (space.kind === 'representatives_board' && (row.boardEmployer ? authority !== 'communicator' : row.authorPersonId !== await linkedPersonOf(ctx))) throw noAuthority('not_space_owner');
  return { space, issuer, authority };
}

// ---------------------------------------------------------------------------------------------
// Review

/** The Legal Entity whose communicators review: the Issuer's, else the author's current one. */
async function reviewLegalEntity(ctx: OperationContext, issuer: IssuerRow, authorPersonId: Id | null): Promise<Id | null> {
  if (issuer.legalEntityId) return issuer.legalEntityId;
  if (!authorPersonId) return null;
  const [own] = await relationshipFacts(ctx, { on: intranetToday(ctx), personIds: [authorPersonId] });
  return own?.legalEntityId ?? null;
}

async function setRow(ctx: CommandContext, row: PublicationRow, values: Partial<typeof intranetPublication.$inferInsert>): Promise<PublicationRow> {
  const [updated] = await ctx.tx.update(intranetPublication).set({ ...values, version: row.version + 1 })
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, row.id))).returning();
  return updated!;
}

const auditSubject = (row: Pick<PublicationRow, 'id'>, issuer?: Pick<IssuerRow, 'legalEntityId'> | null) => ({
  kind: publicationKind,
  id: row.id,
  ...(issuer?.legalEntityId ? { legalEntityId: issuer.legalEntityId } : {}),
});

async function onReviewResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, resolution.subject.id))).for('update');
  if (!row || row.approvalCaseId !== resolution.caseId) return;
  if (resolution.state === 'approved') {
    if (resolution.revision !== row.currentVersionId) return;
    const waiting = row.lifecycle === 'in_review';
    const scheduled = row.scheduledAt !== null && Instant.isAfter(row.scheduledAt, ctx.clock.now());
    const lifecycle = waiting ? (scheduled ? 'scheduled' : 'draft') : row.lifecycle;
    await setRow(ctx, row, { approvedVersionId: resolution.revision as Id, lifecycle });
    await recordAuditEvent(ctx, {
      action: 'intranet.publication.approved',
      subject: auditSubject(row),
      changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.approvedVersionId, from: row.approvedVersionId, to: resolution.revision }] }],
    });
    return;
  }
  if (row.lifecycle !== 'in_review') return;
  await setRow(ctx, row, { lifecycle: 'draft' });
  await recordAuditEvent(ctx, {
    action: 'intranet.publication.review_closed',
    subject: auditSubject(row),
    reason: resolution.state,
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.lifecycle, from: row.lifecycle, to: 'draft' }] }],
  });
}

/**
 * The review of an announcement before it publishes: one communicator whose Grant covers the
 * Issuer's Legal Entity, never the author (the approvals kernel excludes the requester); when no
 * communicator covers it, an administrator who does.
 */
export const publicationReviewType = defineRequestType({
  key: PUBLICATION_REVIEW_TYPE,
  labelKey: 'huvela.intranet.publications.review.request_type',
  subjectKind: publicationKind,
  facts: { legal_entity: 'legal_entity', priority: 'code', category: 'code' },
  defaultRoute: {
    stages: [
      {
        key: 'communicator',
        label: 'huvela.intranet.publications.review.stage',
        approvers: [{ kind: 'profile_holders', profile: COMMUNICATOR_PROFILE, scopeFact: 'legal_entity' }],
        quorum: { kind: 'any' },
      },
    ],
    fallback: { kind: 'profile_holders', profile: FALLBACK_REVIEWER_PROFILE, scopeFact: 'legal_entity' },
  },
  link: subject => editorPage(subject.id),
  onResolved: onReviewResolved,
});

/** Opens (or restarts, on a new version) the review case of the current version. */
async function openReview(ctx: CommandContext, row: PublicationRow, issuer: IssuerRow): Promise<PublicationRow> {
  const legalEntityId = await reviewLegalEntity(ctx, issuer, row.authorPersonId);
  const opened = await openCase(ctx, {
    requestType: PUBLICATION_REVIEW_TYPE,
    subject: { kind: publicationKind, id: row.id, legalEntityId },
    revision: row.currentVersionId!,
    facts: { legal_entity: legalEntityId, priority: row.priority, category: row.category },
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_reviewer');
  // A published announcement stays published while its next version is reviewed.
  const lifecycle = row.publishedVersionId !== null ? row.lifecycle : 'in_review';
  return setRow(ctx, row, { approvalCaseId: opened.caseId, lifecycle });
}

/** Whether the announcement's review case is still open. */
async function reviewOpen(ctx: OperationContext, row: PublicationRow): Promise<boolean> {
  if (row.approvalCaseId === null) return false;
  const status = await caseState(ctx, { caseId: row.approvalCaseId });
  return status !== null && (OPEN_CASE_STATES as readonly string[]).includes(status.state);
}

/**
 * Whether the current version still needs an approval before it may reach readers. `priority` is
 * the current version's (the row holds the published one's once it published); `asks` what the
 * announcement asks of its readers.
 */
export function awaitingApproval(row: PublicationRow, issuer: IssuerRow, asks: Pick<AnnouncementAsks, 'confirmationRequired' | 'commonArea'> = NO_ASKS, showsChildren = false, welcomeVisible = false): boolean {
  return reviewRequired({ priority: row.priority, issuerReviewsAll: issuer.reviewAll || welcomeVisible, confirmationRequired: asks.confirmationRequired, commonArea: asks.commonArea, showsChildren })
    && row.approvedVersionId !== row.currentVersionId;
}

/** `awaitingApproval` with the current version's priority and the announcement's asks read. */
async function pendingApproval(ctx: OperationContext, row: PublicationRow, issuer: IssuerRow): Promise<boolean> {
  const current = await findVersion(ctx, row.currentVersionId!);
  const space = await findSpace(ctx, row.spaceId);
  return space.kind !== 'representatives_board' && awaitingApproval({ ...row, priority: current.priority }, issuer, await asksOf(ctx, row.id), current.showsChildren, space.kind === 'welcome');
}

// ---------------------------------------------------------------------------------------------
// Saving

export interface VariantInput {
  readonly locale: string;
  readonly title: string;
  readonly bodyHtml: string;
}

export interface SaveAnnouncementInput extends AsksInput {
  readonly id?: Id | null;
  /** Default: the Company Space. Fixed once created: a Publication never moves. */
  readonly spaceId?: Id | null;
  /** Required in the Company Space; a Space owner speaks in the bound unit's name by default. */
  readonly issuerId?: Id | null;
  readonly category: string;
  readonly priority: Priority;
  readonly authoritativeLocale: string;
  readonly variants: readonly VariantInput[];
  /**
   * An Audience definition (`audience` kernel), `null` for everyone the Space admits, or absent: on
   * creation the Issuer's default (its Legal Entity), on an edit the current one.
   */
  readonly audience?: unknown;
  readonly expiresAt?: Instant | null;
  readonly commentsOpen?: boolean;
  /** For a new version of a published announcement; `material` by default. */
  readonly changeKind?: ChangeKind | null;
  readonly changeNote?: string | null;
  /**
   * Its images and PDF files, in order: new files, and current ones kept by their Document. Absent
   * keeps the current ones; a change of them is a change of content.
   */
  readonly attachments?: readonly AttachmentInput[] | null;
  readonly showsChildren?: boolean;
  readonly welcomeVisible?: boolean;
  readonly showsIdentifiablePeople?: boolean;
  readonly imageAuthorization?: ImageAuthorization | null;
}

async function checkCategory(ctx: OperationContext, code: string): Promise<string> {
  const items = (await catalogItems(ctx, { kind: categoryCatalog.key })).items;
  if (!items.some(item => item.code === code)) throw refuse('invalid_input', 'unknown_category', ['category']);
  return code;
}

/** The Audience version a save stores: a new one for a new definition, the current one when unchanged. */
async function audienceFor(ctx: CommandContext, input: { audience: unknown; current: Id | null; issuer: IssuerRow; creating: boolean }): Promise<Id | null> {
  if (input.audience === undefined) {
    if (!input.creating) return input.current;
    if ((input.issuer.kind === 'legal_entity' || input.issuer.kind === 'establishment') && input.issuer.legalEntityId) {
      return (await defineAudience(ctx, { definition: { groups: [[{ kind: 'legal_entity', values: [input.issuer.legalEntityId] }]] }, owner: 'intranet' })).version;
    }
    return null;
  }
  if (input.audience === null) return null;
  return (await defineAudience(ctx, { definition: input.audience, owner: 'intranet' })).version;
}

function checkSpecialAnnouncement(space: SpaceRow, input: SaveAnnouncementInput) {
  if (space.kind !== 'welcome' && space.kind !== 'representatives_board') return;
  if (space.kind === 'welcome' && (input.welcomeVisible === false || input.readConfirmation?.required || input.commonArea || input.policyId || input.attachments?.length)) {
    throw refuse('domain_rule_violated', 'welcome_read_only');
  }
  if (space.kind === 'representatives_board' && input.readConfirmation?.required) throw refuseConfirmation('domain_rule_violated', 'not_on_board', ['readConfirmation', 'required']);
  if (space.kind === 'representatives_board' && (input.commonArea || input.policyId || input.priority !== 'normal' || input.showsChildren || input.attachments?.length || input.audience != null)) {
    throw refuse('domain_rule_violated', 'board_announcement_restricted');
  }
}

/** Writes an announcement under an authority already checked (or none, for the demo). */
export async function writeAnnouncement(ctx: CommandContext, input: SaveAnnouncementInput & { readonly newId?: Id; readonly authorPersonId?: Id | null }, options: { readonly check?: boolean } = {}): Promise<PublicationRow> {
  const check = options.check ?? true;
  const { variants, authoritativeLocale } = cleanVariants(input);
  const category = await checkCategory(ctx, input.category);
  const now = ctx.clock.now();
  const expiresAt = input.expiresAt ?? null;
  if (expiresAt !== null && !Instant.isAfter(expiresAt, now)) throw refuse('invalid_input', 'expiry_in_past', ['expiresAt']);
  const changeKind = input.changeKind ?? 'material';
  const changeNote = input.changeNote?.trim() || null;

  if (!input.id) {
    const space = input.spaceId ? await findSpace(ctx, input.spaceId) : input.welcomeVisible ? await ensureWelcomeSpace(ctx) : await ensureCompanySpace(ctx);
    if (space.kind === 'community' || (input.welcomeVisible === true && space.kind !== 'welcome')) throw refuse('domain_rule_violated', 'space_not_supported', ['spaceId']);
    if (space.state !== 'active') throw refuse('domain_rule_violated', 'space_archived', ['spaceId']);
    let issuer: IssuerRow;
    if (input.issuerId) issuer = await findIssuer(ctx, input.issuerId);
    else if (space.kind === 'rule_bound' && space.boundUnitId) issuer = await unitIssuer(ctx, space.boundUnitId);
    else throw refuse('invalid_input', 'issuer_required', ['issuerId']);
    if (issuer.endedAt !== null) throw refuse('domain_rule_violated', 'issuer_ended', ['issuerId']);
    const authority = check ? await requireAuthority(ctx, space, issuer) : null;
    checkSpecialAnnouncement(space, input);
    const audienceVersionId = await audienceFor(ctx, { audience: space.kind === 'representatives_board' || (space.kind === 'welcome' && input.audience === undefined) ? null : input.audience, current: null, issuer, creating: true });
    const asks = await nextAsks(ctx, { current: NO_ASKS, asks: input, published: false, spaceKind: space.kind });
    const authorPersonId = input.authorPersonId !== undefined ? input.authorPersonId : await linkedPersonOf(ctx);
    const plan = planAttachments({ inputs: input.attachments, current: [], owner: 'version' });
    const imagePolicy = await imagePolicyFor(ctx, input, null, plan);
    const [row] = await ctx.tx.insert(intranetPublication).values({
      organizationId: ctx.organization.id,
      ...(input.newId ? { id: input.newId } : {}),
      spaceId: space.id,
      kind: 'announcement',
      authorPersonId,
      issuerId: issuer.id,
      category,
      priority: input.priority,
      audienceVersionId,
      expiresAt,
      commentPolicy: input.commentsOpen && space.kind !== 'welcome' && space.kind !== 'representatives_board' ? 'open' : 'closed',
      boardEmployer: space.kind === 'representatives_board' && authority === 'communicator',
    }).returning();
    const added = await addVersion(ctx, {
      publicationId: row!.id,
      content: { category, priority: input.priority, authoritativeLocale, audienceVersionId, variants, imagePolicy },
      changeKind: 'material',
      changeNote: null,
    });
    const [saved] = await ctx.tx.update(intranetPublication).set({ currentVersionId: added.version.id })
      .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, row!.id))).returning();
    const attached = await writeAttachments(ctx, {
      plan,
      publicationId: row!.id,
      versionId: added.version.id,
      subject: { kind: publicationKind, id: row!.id },
      legalEntityId: () => attachmentLegalEntity(ctx, { issuerLegalEntityId: issuer.legalEntityId, personId: authorPersonId }),
      retentionRule: OFFICIAL_RETENTION,
    });
    const asked = await writeAsks(ctx, row!.id, asks);
    await recordAuditEvent(ctx, {
      action: 'intranet.publication.created',
      subject: auditSubject(row!, issuer),
      changes: [
        { table: intranetPublication, id: row!.id, fields: [{ column: intranetPublication.spaceId, to: space.id }, { column: intranetPublication.issuerId, to: issuer.id }, intranetPublication.priority] },
        ...added.changes,
        ...attached,
        ...asked,
      ],
    });
    return saved!;
  }

  const row = await findPublication(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.lifecycle === 'archived') throw refuse('domain_rule_violated', 'publication_withdrawn');
  if (input.spaceId && input.spaceId !== row.spaceId) throw refuse('invalid_input', 'space_fixed', ['spaceId']);
  const space = await findSpace(ctx, row.spaceId);
  checkSpecialAnnouncement(space, input);
  const issuer = await findIssuer(ctx, input.issuerId ?? row.issuerId!);
  if (issuer.id !== row.issuerId && issuer.endedAt !== null) throw refuse('domain_rule_violated', 'issuer_ended', ['issuerId']);
  if (check) {
    await authorityFor(ctx, row);
    if (issuer.id !== row.issuerId) await requireAuthority(ctx, space, issuer);
  }
  if (row.publishedVersionId !== null && issuer.id !== row.issuerId) throw refuse('domain_rule_violated', 'issuer_fixed_once_published', ['issuerId']);
  const current = await findVersion(ctx, row.currentVersionId!);
  const audienceVersionId = await audienceFor(ctx, { audience: input.audience, current: current.audienceVersionId, issuer, creating: false });
  const currentAsks = await asksOf(ctx, row.id);
  const asks = await nextAsks(ctx, { current: currentAsks, asks: input, published: row.publishedVersionId !== null, spaceKind: space.kind });
  // What the announcement asks is part of what review approves: a change of it is a change of content.
  const plan = planAttachments({ inputs: input.attachments, current: await attachmentsOfVersion(ctx, current.id), owner: 'version' });
  const imagePolicy = await imagePolicyFor(ctx, input, current, plan);
  const content: Content = { category, priority: input.priority, authoritativeLocale, audienceVersionId, variants, imagePolicy };
  const changed = !await sameContent(ctx, current, content) || !sameAsks(currentAsks, asks) || plan.changed;
  const added = changed ? await addVersion(ctx, { publicationId: row.id, content, changeKind, changeNote }) : null;
  const attached = added
    ? await writeAttachments(ctx, {
        plan,
        publicationId: row.id,
        versionId: added.version.id,
        subject: { kind: publicationKind, id: row.id },
        legalEntityId: () => attachmentLegalEntity(ctx, { issuerLegalEntityId: issuer.legalEntityId, personId: row.authorPersonId }),
        retentionRule: OFFICIAL_RETENTION,
      })
    : [];
  const asked = await writeAsks(ctx, row.id, asks);
  const unpublished = row.publishedVersionId === null;
  let saved = await setRow(ctx, row, {
    issuerId: issuer.id,
    expiresAt,
    commentPolicy: input.commentsOpen && space.kind !== 'welcome' && space.kind !== 'representatives_board' ? 'open' : 'closed',
    ...(added ? { currentVersionId: added.version.id } : {}),
    // Until it first publishes, the row describes the current version.
    ...(unpublished ? { category, priority: input.priority, audienceVersionId } : {}),
  });
  await recordAuditEvent(ctx, {
    action: added ? 'intranet.publication.revised' : 'intranet.publication.changed',
    subject: auditSubject(row, issuer),
    changes: [
      { table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.expiresAt, from: row.expiresAt, to: expiresAt }, { column: intranetPublication.currentVersionId, from: row.currentVersionId, to: saved.currentVersionId }] },
      ...(added?.changes ?? []),
      ...attached,
      ...asked,
    ],
  });
  // A change of content restarts a review in progress, and sends an approved schedule back to
  // review: an approval binds a version.
  if (added) {
    const reviewing = await reviewOpen(ctx, saved);
    const approvedSchedule = saved.lifecycle === 'scheduled'
      && space.kind !== 'representatives_board'
      && reviewRequired({ priority: input.priority, issuerReviewsAll: issuer.reviewAll || space.kind === 'welcome', confirmationRequired: asks.confirmationRequired, commonArea: asks.commonArea, showsChildren: imagePolicy.showsChildren });
    if (reviewing || approvedSchedule) saved = await openReview(ctx, saved, issuer);
  }
  return saved;
}

/** Creates or edits an announcement draft. */
export const saveAnnouncement = defineCommand('intranet.saveAnnouncement', async (ctx, input: SaveAnnouncementInput): Promise<{ id: Id; version: number }> => {
  const row = await writeAnnouncement(ctx, input);
  return { id: row.id, version: row.version };
});

/** Sends the current version to review. */
export async function writeSubmission(ctx: CommandContext, row: PublicationRow, issuer: IssuerRow): Promise<PublicationRow> {
  if (row.lifecycle === 'archived') throw refuse('domain_rule_violated', 'publication_withdrawn');
  if (row.approvedVersionId === row.currentVersionId) throw refuse('domain_rule_violated', 'already_approved');
  const saved = await openReview(ctx, row, issuer);
  await recordAuditEvent(ctx, {
    action: 'intranet.publication.submitted',
    subject: auditSubject(row, issuer),
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.approvalCaseId, from: row.approvalCaseId, to: saved.approvalCaseId }, intranetPublication.currentVersionId] }],
  });
  return saved;
}

export const submitForReview = defineCommand('intranet.submitForReview', async (ctx, input: { id: Id }): Promise<{ id: Id; version: number; approvalCaseId: Id | null }> => {
  const row = await findPublication(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const { issuer } = await authorityFor(ctx, row);
  const saved = await writeSubmission(ctx, row, issuer);
  return { id: saved.id, version: saved.version, approvalCaseId: saved.approvalCaseId };
});

// ---------------------------------------------------------------------------------------------
// Publishing

/** The current version reaches readers now: the event, the notification of an important one. */
async function release(ctx: CommandContext, row: PublicationRow, issuer: IssuerRow): Promise<PublicationRow> {
  const version = await findVersion(ctx, row.currentVersionId!);
  if (version.showsChildren) await trackChildImages(ctx, version, issuer.legalEntityId);
  const first = row.publishedVersionId === null;
  const now = ctx.clock.now();
  const saved = await setRow(ctx, row, {
    lifecycle: 'published',
    publishedVersionId: version.id,
    publishedAt: first ? now : row.publishedAt,
    scheduledAt: null,
    category: version.category,
    priority: version.priority,
    audienceVersionId: version.audienceVersionId,
  });
  await cancel(ctx, publishScheduledWork, { key: `publish:${row.id}` });
  await recordAuditEvent(ctx, {
    action: 'intranet.publication.published',
    subject: auditSubject(row, issuer),
    changes: [{
      table: intranetPublication,
      id: row.id,
      fields: [{ column: intranetPublication.lifecycle, from: row.lifecycle, to: 'published' }, { column: intranetPublication.publishedVersionId, from: row.publishedVersionId, to: version.id }],
    }],
  });
  await publishEvent(ctx, publicationPublished, {
    subject: { kind: publicationKind, id: row.id },
    data: { publicationId: row.id, kind: row.kind, spaceId: row.spaceId, versionId: version.id, number: version.number, first },
  });
  // A confirmation-required announcement stores its requests and sends their notice, in place of the important one.
  const { asked } = await onRelease(ctx, { row: saved, version, first, issuer });
  if (!asked && version.priority === 'important' && (first || version.changeKind === 'material')) await notifyImportant(ctx, saved, issuer, version.id);
  return saved;
}

/** Tells the addressed readers of an important announcement, once per version, each checked by the visibility rule. */
async function notifyImportant(ctx: CommandContext, row: PublicationRow, issuer: IssuerRow, versionId: Id): Promise<void> {
  const space = await findSpace(ctx, row.spaceId);
  const reach = await reachOf(ctx, { space, audienceVersionId: row.audienceVersionId, on: intranetToday(ctx) });
  const recipients: { personId: Id }[] = [];
  for (const personId of reach.addressed) {
    if ((await canSee(ctx, await subjectOf(ctx, personId), row, { space })).visible) recipients.push({ personId });
  }
  if (recipients.length === 0) return;
  const variants = (await variantsOf(ctx, [versionId])).get(versionId) ?? [];
  const version = await findVersion(ctx, versionId);
  const title = (variants.find(variant => variant.locale === version.authoritativeLocale) ?? variants[0])?.title ?? '';
  await emit(ctx, {
    type: importantAnnouncementType,
    recipients,
    subject: { kind: publicationKind, id: row.id, legalEntityId: issuer.legalEntityId },
    params: { title, issuer: issuer.name },
    key: `intranet.important:${versionId}`,
  });
}

export interface PublishInput {
  readonly id: Id;
  /** When to publish; absent or past: now. */
  readonly at?: Instant | null;
  /** The codes of the warnings of `checkPublication` the author read. */
  readonly acknowledged?: readonly string[];
}

/** Publishes or schedules under an authority already checked; the command, the due work and the demo come here. */
export async function writePublication(ctx: CommandContext, row: PublicationRow, input: Omit<PublishInput, 'id'>, options: { readonly warnings?: boolean } = {}): Promise<PublicationRow> {
  if (row.lifecycle === 'archived') throw refuse('domain_rule_violated', 'publication_withdrawn');
  const issuer = await findIssuer(ctx, row.issuerId!);
  const now = ctx.clock.now();
  const at = input.at ?? null;
  const timing = checkTiming({ at, expiresAt: row.expiresAt, now });
  if (timing) throw refuse('invalid_input', timing, [timing === 'schedule_in_past' ? 'at' : 'expiresAt']);
  const later = at !== null && Instant.isAfter(at, now);
  if (later && (await findSpace(ctx, row.spaceId)).kind === 'representatives_board') throw refuse('domain_rule_violated', 'board_schedule_unsupported');
  if (row.publishedVersionId === row.currentVersionId && !later) throw refuse('domain_rule_violated', 'already_published');
  const blocked = await confirmationBlock(ctx, row, intranetToday(ctx));
  if (blocked) throw refuseConfirmation('domain_rule_violated', blocked);
  if (options.warnings ?? true) {
    const open = unacknowledged((await warningsOf(ctx, row, { at: later ? at : now })).warnings, input.acknowledged ?? []);
    if (open.length > 0) throw refuse('domain_rule_violated', 'unacknowledged_warnings', ['acknowledged'], { codes: open.join(', ') });
  }
  const pending = await pendingApproval(ctx, row, issuer);
  if (pending && !later) throw refuse('domain_rule_violated', 'review_pending');
  if (!later) return release(ctx, row, issuer);

  // A schedule: the due work publishes at `at` if, and only if, the version is approved by then.
  let saved = await setRow(ctx, row, {
    scheduledAt: at,
    lifecycle: row.publishedVersionId !== null ? row.lifecycle : pending ? 'in_review' : 'scheduled',
  });
  await schedule(ctx, publishScheduledWork, { subject: { kind: publicationKind, id: row.id }, key: `publish:${row.id}`, due: at, payload: { publicationId: row.id } });
  await recordAuditEvent(ctx, {
    action: 'intranet.publication.scheduled',
    subject: auditSubject(row, issuer),
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.scheduledAt, from: row.scheduledAt, to: at }] }],
  });
  // Scheduling a version that needs review sends it to review; the same version again changes nothing there.
  if (pending) saved = await writeSubmission(ctx, saved, issuer);
  return saved;
}

export const publish = defineCommand('intranet.publish', async (ctx, input: PublishInput): Promise<{ id: Id; version: number; lifecycle: PublicationRow['lifecycle'] }> => {
  const row = await findPublication(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await authorityFor(ctx, row);
  const saved = await writePublication(ctx, row, input);
  return { id: saved.id, version: saved.version, lifecycle: saved.lifecycle };
});

/**
 * The due work at a scheduled instant: publishes the current version when it is still scheduled
 * for now and approved where review is required; otherwise it does nothing and the announcement
 * waits (a schedule that arrives during review does not publish).
 */
export async function onPublishDue(ctx: CommandContext, publicationId: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, publicationId))).for('update');
  if (!row || row.lifecycle === 'archived' || row.scheduledAt === null || Instant.isAfter(row.scheduledAt, ctx.clock.now())) return;
  if (row.publishedVersionId === row.currentVersionId) return;
  const issuer = await findIssuer(ctx, row.issuerId!);
  if (await pendingApproval(ctx, row, issuer)) {
    await recordAuditEvent(ctx, { action: 'intranet.publication.schedule_waited', subject: auditSubject(row, issuer), reason: 'review_pending' });
    return;
  }
  const blocked = await confirmationBlock(ctx, row, intranetToday(ctx));
  if (blocked) {
    await recordAuditEvent(ctx, { action: 'intranet.publication.schedule_waited', subject: auditSubject(row, issuer), reason: blocked });
    return;
  }
  await release(ctx, row, issuer);
}

// ---------------------------------------------------------------------------------------------
// Withdrawing and pinning

export async function writeWithdrawal(ctx: CommandContext, row: PublicationRow, reason: string): Promise<PublicationRow> {
  const text = reason.trim();
  if (text.length === 0) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.lifecycle === 'archived') throw refuse('domain_rule_violated', 'publication_withdrawn');
  const wasPublished = row.publishedVersionId !== null;
  const saved = await setRow(ctx, row, { lifecycle: 'archived', withdrawnAt: ctx.clock.now(), withdrawnReason: text, pinnedUntil: null, scheduledAt: null });
  await cancel(ctx, publishScheduledWork, { key: `publish:${row.id}` });
  if (row.approvalCaseId && await reviewOpen(ctx, row)) await cancelCase(ctx, { caseId: row.approvalCaseId, reason: 'The announcement was withdrawn' });
  await onWithdrawn(ctx, row);
  await recordAuditEvent(ctx, {
    action: 'intranet.publication.withdrawn',
    subject: auditSubject(row),
    reason: text,
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.lifecycle, from: row.lifecycle, to: 'archived' }] }],
  });
  if (wasPublished) {
    await publishEvent(ctx, publicationWithdrawn, { subject: { kind: publicationKind, id: row.id }, data: { publicationId: row.id, kind: row.kind, spaceId: row.spaceId } });
  }
  return saved;
}

export const withdraw = defineCommand('intranet.withdraw', async (ctx, input: { id: Id; reason: string }): Promise<{ id: Id; version: number }> => {
  const row = await findPublication(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await authorityFor(ctx, row);
  const saved = await writeWithdrawal(ctx, row, input.reason);
  return { id: saved.id, version: saved.version };
});

export async function writePin(ctx: CommandContext, row: PublicationRow, until: Instant | null): Promise<PublicationRow> {
  const now = ctx.clock.now();
  const visible = row.lifecycle === 'published' && (row.expiresAt === null || Instant.isAfter(row.expiresAt, now));
  const refusal = checkPin({ until, now, priority: row.priority, published: visible, expiresAt: row.expiresAt });
  if (refusal) throw refuse(refusal === 'pin_not_important' || refusal === 'pin_not_published' ? 'domain_rule_violated' : 'invalid_input', refusal, ['until']);
  if (until !== null) {
    const pinned = await ctx.tx.select({ id: intranetPublication.id, pinnedUntil: intranetPublication.pinnedUntil, expiresAt: intranetPublication.expiresAt }).from(intranetPublication).where(and(
      eq(intranetPublication.organizationId, ctx.organization.id),
      eq(intranetPublication.spaceId, row.spaceId),
      eq(intranetPublication.lifecycle, 'published'),
      ne(intranetPublication.id, row.id),
      gt(intranetPublication.pinnedUntil, now),
    ));
    const active = pinned.filter(item => pinActive(item.pinnedUntil, now) && (item.expiresAt === null || Instant.isAfter(item.expiresAt, now)));
    if (active.length >= MAX_PINS_PER_SPACE) throw refuse('domain_rule_violated', 'too_many_pins', ['until'], { max: MAX_PINS_PER_SPACE });
  }
  const saved = await setRow(ctx, row, { pinnedUntil: until });
  await recordAuditEvent(ctx, {
    action: until === null ? 'intranet.publication.unpinned' : 'intranet.publication.pinned',
    subject: auditSubject(row),
    changes: [{ table: intranetPublication, id: row.id, fields: [{ column: intranetPublication.pinnedUntil, from: row.pinnedUntil, to: until }] }],
  });
  return saved;
}

export const pin = defineCommand('intranet.pin', async (ctx, input: { id: Id; until: Instant | null }): Promise<{ id: Id; version: number; pinnedUntil: Instant | null }> => {
  const row = await findPublication(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  await authorityFor(ctx, row);
  const saved = await writePin(ctx, row, input.until);
  return { id: saved.id, version: saved.version, pinnedUntil: saved.pinnedUntil };
});
