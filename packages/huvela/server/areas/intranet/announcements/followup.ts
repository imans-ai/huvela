/**
 * The Follow-up List and readership (ADR 0142): control for managers of who saw an announcement
 * and did not confirm it and who has not seen it yet. For one confirmation-required announcement
 * at a time, one state per addressed Person, never a date, an
 * age or an order of opening.
 *
 * - `confirmations(ctx, { publicationId })`: the publishing team's list, within their Grant
 *   population (`huvela.intranet.readership_view`, or `huvela.intranet.announce` for the author's own).
 * - `teamConfirmations(ctx, { publicationId? })`: the line manager's list (`huvela.team.use`) of
 *   current direct reports as of today, never the chain, former reports or a former manager; without
 *   an announcement, the live announcements those reports were asked to confirm, with counts.
 * - Both: states from `followUpState`, the Acceptance of a linked policy read live and never
 *   stored, sorted by name, and one access-log entry per opening (actor, rule, announcement,
 *   number of rows). There is no export, print or outbox event, and no view of one person across
 *   announcements.
 * - `readership(ctx, { publicationId })`: aggregates (live totals; breakdowns only at the frozen
 *   checkpoints, cells under five suppressed, none under ten addressed).
 * - `remindPending(ctx, { publicationId })`: the publishing team's one manual reminder per version.
 * - `printableNotice(ctx, { id })`: a common-area announcement as a printable notice with a QR code
 *   to the short route; reading it is not an open.
 * - `sendSafetyAlert(ctx, { id, reason })`: the urgent notification `intranet.safety_alert` under
 *   `huvela.intranet.alert`, once, with its reason recorded.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type SQL, and, eq, inArray, ne } from 'drizzle-orm';
import { linkedPersonOf, population } from '../../../kernel/access';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { findSpace } from '../spaces/spaces';
import { authorityFor, findPublication } from '../publications/announcements';
import { variantsOf, versionsOf } from '../publications/content';
import { pickVariant } from '../publications/domain/model';
import { findIssuer } from '../publications/issuers';
import { INTRANET_ANNOUNCE, intranetToday, publicationKind } from '../publications/kinds';
import { type PersonLabel, personLabels } from '../publications/names';
import { reachOf } from '../publications/reach';
import { intranetPublication } from '../publications/schema';
import { type PublicationRow, canSee, readerOf, subjectOf } from '../publications/visibility';
import {
  FOLLOW_UP_STATES, type FollowUpQualifier, type FollowUpState, detailShown, followUpState,
} from './domain/followup';
import { type Checkpoint, type Dimension, type ReadershipCounts, type StoredCell, ZERO_COUNTS, addTo } from './domain/readership';
import { outsideFollowUp, refuseConfirmation } from './errors';
import { FOLLOW_UP_RULES, INTRANET_ALERT, INTRANET_READERSHIP_VIEW, TEAM_USE } from './kinds';
import { acceptanceOf, addressedCount } from './mine';
import type { AcceptanceState } from './ports';
import {
  type RequestRow, attestedAmong, legalEntitiesOf, openedAmong, pausedAmong, reachAmong, requestsOf, sendReminder,
} from './requests';
import { asksRow, detailCache } from './settings';
import { intranetAnnouncement, intranetReadConfirmation, intranetReadConfirmationRequest, intranetReadershipCheckpoint, intranetReadershipCounter } from './schema';
import { safetyAlertType } from './signals';

/** Written with every access-log entry of the list: it is for follow-up and is not a conduct record. */
const FOLLOW_UP_REASON = 'Follow-up List of a confirmation-required announcement';

/** One addressed person on the list. */
export interface FollowUpPerson {
  readonly personId: Id;
  readonly label: PersonLabel;
  readonly state: FollowUpState;
  readonly qualifier: FollowUpQualifier | null;
  /** The Acceptance of the linked policy's current version; `null` when no policy is linked. */
  readonly acceptance: AcceptanceState | null;
}

export interface FollowUpView {
  readonly publication: {
    readonly id: Id;
    readonly title: string;
    readonly issuer: string | null;
    /** The number of the version asked. */
    readonly versionNumber: number;
    readonly expired: boolean;
  };
  /** Whom the list is for: the publishing team or the line manager. */
  readonly audience: 'publishers' | 'manager';
  /** The opened split may appear: ten addressed or more, not expired, and the switch on for someone. */
  readonly detail: boolean;
  readonly policyLinked: boolean;
  /** How many people are in each state, for the bar. */
  readonly counts: Readonly<Record<FollowUpState, number>>;
  /** Sorted by name. */
  readonly people: readonly FollowUpPerson[];
  /** The publishing team may still send its one manual reminder for this version. */
  readonly canRemind: boolean;
}

const emptyCounts = (): Record<FollowUpState, number> => Object.fromEntries(FOLLOW_UP_STATES.map(state => [state, 0])) as Record<FollowUpState, number>;

/** The confirmation-required announcement and the version it asks about, or `not_found`. */
async function askedAnnouncement(ctx: OperationContext, publicationId: Id): Promise<{ row: PublicationRow; versionId: Id; policyId: Id | null; remindedVersionId: Id | null }> {
  const row = await findPublication(ctx, publicationId);
  const asks = await asksRow(ctx, row.id);
  if (!asks?.confirmationRequired || !asks.basisVersionId || row.publishedVersionId === null) {
    throw new HuvelaError('not_found', { params: { subject: 'publication' }, message: 'intranet: no confirmation-required announcement' });
  }
  return { row, versionId: asks.basisVersionId, policyId: asks.policyId, remindedVersionId: asks.remindedVersionId };
}

async function titleOf(ctx: OperationContext, row: PublicationRow, versionId: Id, locale: string | null): Promise<{ title: string; number: number }> {
  const versions = await versionsOf(ctx, row.id);
  const version = versions.find(item => item.id === versionId)!;
  const variants = (await variantsOf(ctx, [versionId])).get(versionId) ?? [];
  return { title: pickVariant(variants, { locale, authoritative: version.authoritativeLocale })?.variant.title ?? '', number: version.number };
}

/** The rows of the list for some requests: the fixed projection, decided by `followUpState`. */
async function projectList(
  ctx: OperationContext,
  input: { readonly row: PublicationRow; readonly versionId: Id; readonly policyId: Id | null; readonly requests: readonly RequestRow[] },
): Promise<{ people: FollowUpPerson[]; counts: Record<FollowUpState, number>; detail: boolean }> {
  const { row, versionId, requests } = input;
  const today = intranetToday(ctx);
  const personIds = requests.map(request => request.personId);
  const expired = row.expiresAt !== null && !Instant.isAfter(row.expiresAt, ctx.clock.now());
  const addressed = await addressedCount(ctx, versionId);
  const opened = await openedAmong(ctx, versionId, personIds);
  const attested = await attestedAmong(ctx, versionId, personIds);
  const reach = await reachAmong(ctx, personIds);
  const paused = await pausedAmong(ctx, requests.filter(request => request.state === 'pending'), today);
  const entities = await legalEntitiesOf(ctx, personIds, today);
  const allowed = detailCache(ctx, today);
  const acceptance = input.policyId ? await acceptanceOf(ctx, input.policyId, personIds) : null;
  const labels = await personLabels(ctx, personIds);
  const counts = emptyCounts();
  const list: FollowUpPerson[] = [];
  let anyDetail = false;
  for (const request of requests) {
    const own = entities.get(request.personId) ?? (request.legalEntityId ? [request.legalEntityId] : []);
    const detail = detailShown({ addressed, expired, allowed: await allowed(own) });
    anyDetail ||= detail && request.openStateShared;
    const decided = followUpState({
      request: request.state,
      shared: request.openStateShared,
      detail,
      // "Opened" is told only while the request is pending and the announcement has not expired.
      opened: request.state === 'pending' && !expired && opened.has(request.personId),
      attested: attested.has(request.personId),
      reach: reach.get(request.personId) ?? 'personal',
      paused: paused.has(request.personId),
    });
    counts[decided.state] += 1;
    list.push({
      personId: request.personId,
      label: labels.get(request.personId) ?? { personId: request.personId, name: null, standing: 'restricted' },
      state: decided.state,
      qualifier: decided.qualifier,
      acceptance: acceptance ? acceptance[request.personId] ?? 'not_required' : null,
    });
  }
  list.sort((a, b) => (a.label.name ?? '\uffff').localeCompare(b.label.name ?? '\uffff', 'pt-BR') || a.personId.localeCompare(b.personId));
  return { people: list, counts, detail: anyDetail };
}

/** Writes the access-log entry of one opening of the list. */
async function logOpening(ctx: OperationContext, rule: string, publicationId: Id, personIds: readonly Id[]): Promise<void> {
  await writeAccessLog(ctx, {
    allowedBy: { rule },
    access: 'read',
    dataClasses: ['intranet_activity'],
    subjects: { kind: publicationKind, ids: [publicationId], personIds, query: { rows: personIds.length } },
    reason: FOLLOW_UP_REASON,
  });
}

/** The requests of a version the actor reaches as the publishing team, and under which rule. */
async function publisherRequests(ctx: OperationContext, row: PublicationRow, versionId: Id): Promise<{ rule: string; requests: RequestRow[] }> {
  let capability: PermissionCode;
  let rule: string = FOLLOW_UP_RULES.publisher;
  if (ctx.can(INTRANET_READERSHIP_VIEW)) capability = INTRANET_READERSHIP_VIEW;
  else if (ctx.can(INTRANET_ANNOUNCE)) {
    const personId = await linkedPersonOf(ctx);
    if (personId === null || row.authorPersonId !== personId) throw outsideFollowUp('not_a_publisher');
    capability = INTRANET_ANNOUNCE;
    rule = FOLLOW_UP_RULES.author;
  }
  else throw new HuvelaError('no_permission', { params: { permission: INTRANET_READERSHIP_VIEW }, message: `intranet: needs ${INTRANET_READERSHIP_VIEW}` });
  const where: SQL = await population(ctx, {
    capability,
    subject: { person: intranetReadConfirmationRequest.personId, relationship: intranetReadConfirmationRequest.relationshipId, legalEntity: intranetReadConfirmationRequest.legalEntityId },
  });
  const requests = await ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, versionId),
    ne(intranetReadConfirmationRequest.state, 'superseded'),
    where,
  ));
  return { rule, requests };
}

/** The publishing team's Follow-up List of one announcement, within the Grant population. */
export const confirmations = defineQuery('intranet.confirmations', async (ctx, input: { publicationId: Id; locale?: string | null }): Promise<FollowUpView> => {
  const { row, versionId, policyId, remindedVersionId } = await askedAnnouncement(ctx, input.publicationId);
  const { rule, requests } = await publisherRequests(ctx, row, versionId);
  const projected = await projectList(ctx, { row, versionId, policyId, requests });
  await logOpening(ctx, rule, row.id, requests.map(request => request.personId));
  const { title, number } = await titleOf(ctx, row, versionId, input.locale ?? null);
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  const expired = row.expiresAt !== null && !Instant.isAfter(row.expiresAt, ctx.clock.now());
  return {
    publication: { id: row.id, title, issuer: issuer?.name ?? null, versionNumber: number, expired },
    audience: 'publishers',
    detail: projected.detail,
    policyLinked: policyId !== null,
    counts: projected.counts,
    people: projected.people,
    canRemind: !expired && remindedVersionId !== versionId && projected.counts.not_opened + projected.counts.opened_not_confirmed + projected.counts.pending > 0,
  };
});

/** The Persons who are the actor's current direct reports today: never the chain, never former reports. */
export async function currentDirectReports(ctx: OperationContext): Promise<Id[]> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return [];
  const on = intranetToday(ctx);
  const own = await people(ctx).relationshipsOf(ctx, { personId, on });
  const relationshipIds = new Set<Id>();
  for (const relationship of own) {
    for (const id of await people(ctx).reports(ctx, { managerRelationshipId: relationship.relationshipId, on, depth: 1 })) relationshipIds.add(id);
  }
  if (relationshipIds.size === 0) return [];
  const facts = await relationshipFacts(ctx, { on, relationshipIds: [...relationshipIds] });
  return [...new Set(facts.map(item => item.personId))].filter(id => id !== personId);
}

/** One announcement the manager's reports were asked to confirm. */
export interface TeamAnnouncement {
  readonly id: Id;
  readonly title: string;
  readonly issuer: string | null;
  readonly asked: number;
  readonly confirmed: number;
  /** Still to confirm (told in person counts here: an Attestation never closes a request). */
  readonly pending: number;
}

export interface TeamConfirmationsView {
  readonly announcements: readonly TeamAnnouncement[];
  readonly list: FollowUpView | null;
}

function needTeam(ctx: OperationContext): void {
  if (!ctx.can(TEAM_USE)) throw new HuvelaError('no_permission', { params: { permission: TEAM_USE }, message: `intranet: needs ${TEAM_USE}` });
}

/**
 * The line manager's Follow-up List of one announcement for current direct reports, or, without
 * an announcement, the live ones those reports were asked to confirm.
 */
export const teamConfirmations = defineQuery('intranet.teamConfirmations', async (ctx, input: { publicationId?: Id | null; locale?: string | null }): Promise<TeamConfirmationsView> => {
  needTeam(ctx);
  const reports = await currentDirectReports(ctx);
  const locale = input.locale ?? null;
  if (!input.publicationId) {
    if (reports.length === 0) return { announcements: [], list: null };
    const rows = await ctx.tx.select({ request: intranetReadConfirmationRequest, publication: intranetPublication }).from(intranetReadConfirmationRequest)
      .innerJoin(intranetAnnouncement, and(
        eq(intranetAnnouncement.organizationId, intranetReadConfirmationRequest.organizationId),
        eq(intranetAnnouncement.publicationId, intranetReadConfirmationRequest.publicationId),
        eq(intranetAnnouncement.basisVersionId, intranetReadConfirmationRequest.versionId),
      ))
      .innerJoin(intranetPublication, and(eq(intranetPublication.organizationId, intranetReadConfirmationRequest.organizationId), eq(intranetPublication.id, intranetReadConfirmationRequest.publicationId)))
      .where(and(
        eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
        inArray(intranetReadConfirmationRequest.personId, reports),
        ne(intranetReadConfirmationRequest.state, 'superseded'),
        eq(intranetPublication.lifecycle, 'published'),
      ));
    const now = ctx.clock.now();
    const byPublication = new Map<Id, { row: PublicationRow; versionId: Id; requests: RequestRow[] }>();
    for (const { request, publication } of rows) {
      if (publication.expiresAt !== null && !Instant.isAfter(publication.expiresAt, now)) continue;
      const entry = byPublication.get(publication.id) ?? { row: publication, versionId: request.versionId, requests: [] };
      entry.requests.push(request);
      byPublication.set(publication.id, entry);
    }
    const announcements: TeamAnnouncement[] = [];
    for (const { row, versionId, requests } of byPublication.values()) {
      const { title } = await titleOf(ctx, row, versionId, locale);
      const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
      announcements.push({
        id: row.id,
        title,
        issuer: issuer?.name ?? null,
        asked: requests.filter(request => request.state !== 'not_applicable').length,
        confirmed: requests.filter(request => request.state === 'confirmed').length,
        pending: requests.filter(request => request.state === 'pending').length,
      });
    }
    announcements.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR') || a.id.localeCompare(b.id));
    return { announcements, list: null };
  }
  const { row, versionId, policyId } = await askedAnnouncement(ctx, input.publicationId);
  const requests = (await requestsOf(ctx, versionId, reports)).filter(request => request.state !== 'superseded');
  const projected = await projectList(ctx, { row, versionId, policyId, requests });
  await logOpening(ctx, FOLLOW_UP_RULES.manager, row.id, requests.map(request => request.personId));
  const { title, number } = await titleOf(ctx, row, versionId, locale);
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  return {
    announcements: [],
    list: {
      publication: { id: row.id, title, issuer: issuer?.name ?? null, versionNumber: number, expired: row.expiresAt !== null && !Instant.isAfter(row.expiresAt, ctx.clock.now()) },
      audience: 'manager',
      detail: projected.detail,
      policyLinked: policyId !== null,
      counts: projected.counts,
      people: projected.people,
      canRemind: false,
    },
  };
});

// ---------------------------------------------------------------------------------------------
// Readership

export interface ReadershipView {
  readonly publication: { readonly id: Id; readonly title: string; readonly confirmationRequired: boolean };
  /** Live totals within the actor's Grant population; `opened` is `null` once it can no longer be told for that population. */
  readonly totals: Omit<ReadershipCounts, 'opened'> & { readonly opened: number | null };
  /** The frozen breakdowns, each by one dimension, cells already suppressed. */
  readonly checkpoints: readonly { readonly checkpoint: Checkpoint; readonly dimension: Dimension; readonly cells: readonly StoredCell[] }[];
}

/** Readership aggregates of one announcement for `huvela.intranet.readership_view`. */
export const readership = defineQuery('intranet.readership', async (ctx, input: { publicationId: Id; locale?: string | null }): Promise<ReadershipView> => {
  const readingSpace = await findSpace(ctx, (await findPublication(ctx, input.publicationId)).spaceId);
  if (readingSpace.kind === 'representatives_board' || readingSpace.kind === 'welcome') throw refuseConfirmation('domain_rule_violated', 'no_readership');
  if (!ctx.can(INTRANET_READERSHIP_VIEW)) throw new HuvelaError('no_permission', { params: { permission: INTRANET_READERSHIP_VIEW }, message: `intranet: needs ${INTRANET_READERSHIP_VIEW}` });
  const row = await findPublication(ctx, input.publicationId);
  if (row.publishedVersionId === null) throw new HuvelaError('not_found', { params: { subject: 'publication' }, message: 'intranet: not published' });
  const asks = await asksRow(ctx, row.id);
  const versionId = asks?.basisVersionId ?? row.publishedVersionId;
  const { title } = await titleOf(ctx, row, versionId, input.locale ?? null);
  const [counter] = await ctx.tx.select().from(intranetReadershipCounter)
    .where(and(eq(intranetReadershipCounter.organizationId, ctx.organization.id), eq(intranetReadershipCounter.versionId, versionId)));
  const checkpoints = (await ctx.tx.select().from(intranetReadershipCheckpoint)
    .where(and(eq(intranetReadershipCheckpoint.organizationId, ctx.organization.id), eq(intranetReadershipCheckpoint.versionId, versionId))))
    .map(item => ({ checkpoint: item.checkpoint, dimension: item.dimension, cells: item.cells }));
  if (!asks?.confirmationRequired) {
    const space = await findSpace(ctx, row.spaceId);
    const reach = await reachOf(ctx, { space, audienceVersionId: row.audienceVersionId, on: intranetToday(ctx) });
    const signIn = [...(await reachAmong(ctx, reach.addressed)).values()].filter(value => value === 'personal').length;
    return {
      publication: { id: row.id, title, confirmationRequired: false },
      totals: { ...ZERO_COUNTS, addressed: reach.addressed.length, signIn, opened: counter?.opened ?? 0 },
      checkpoints,
    };
  }
  const { requests } = await publisherRequests(ctx, row, versionId);
  const all = await addressedCount(ctx, versionId);
  const personIds = requests.map(request => request.personId);
  const reach = await reachAmong(ctx, personIds);
  const attested = await attestedAmong(ctx, versionId, personIds);
  const opened = await openedAmong(ctx, versionId, personIds);
  const methods = requests.length > 0
    ? await ctx.tx.select({ requestId: intranetReadConfirmation.requestId, method: intranetReadConfirmation.method }).from(intranetReadConfirmation)
        .where(and(eq(intranetReadConfirmation.organizationId, ctx.organization.id), inArray(intranetReadConfirmation.requestId, requests.map(request => request.id))))
    : [];
  let totals = ZERO_COUNTS;
  for (const request of requests) {
    if (request.state === 'superseded') continue;
    const method = methods.find(item => item.requestId === request.id)?.method;
    totals = addTo(totals, {
      addressed: 1,
      signIn: reach.get(request.personId) === 'personal' ? 1 : 0,
      confirmedPersonal: request.state === 'confirmed' && method !== 'kiosk' ? 1 : 0,
      confirmedKiosk: request.state === 'confirmed' && method === 'kiosk' ? 1 : 0,
      attested: attested.has(request.personId) ? 1 : 0,
      pending: request.state === 'pending' ? 1 : 0,
      notApplicable: request.state === 'not_applicable' ? 1 : 0,
    });
  }
  // The counter covers everyone asked; for a part of them, the rows tell until they are purged.
  const whole = requests.length === all;
  const openedCount = whole ? counter?.opened ?? 0 : opened.size > 0 ? opened.size : null;
  return { publication: { id: row.id, title, confirmationRequired: true }, totals: { ...totals, opened: openedCount }, checkpoints };
});

// ---------------------------------------------------------------------------------------------
// The manual reminder, the printable notice, the safety alert

/** The publishing team's one manual reminder for the version asked: to people still pending, not told in person and not away. */
export const remindPending = defineCommand('intranet.remindPending', async (ctx, input: { publicationId: Id }): Promise<{ reminded: number }> => {
  const { row, versionId, remindedVersionId } = await askedAnnouncement(ctx, input.publicationId);
  await authorityFor(ctx, row);
  if (row.expiresAt !== null && !Instant.isAfter(row.expiresAt, ctx.clock.now())) throw refuseConfirmation('domain_rule_violated', 'announcement_expired');
  if (remindedVersionId === versionId) throw refuseConfirmation('domain_rule_violated', 'already_reminded');
  const pending = (await requestsOf(ctx, versionId)).filter(request => request.state === 'pending');
  const attested = await attestedAmong(ctx, versionId, pending.map(request => request.personId));
  const paused = await pausedAmong(ctx, pending, intranetToday(ctx));
  const asks = (await asksRow(ctx, row.id))!;
  await ctx.tx.update(intranetAnnouncement).set({ remindedVersionId: versionId })
    .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.id, asks.id)));
  let reminded = 0;
  for (const request of pending) {
    if (attested.has(request.personId) || paused.has(request.personId)) continue;
    await sendReminder(ctx, request, `intranet.reminder:${request.id}:manual`);
    reminded += 1;
  }
  await recordAuditEvent(ctx, {
    action: 'intranet.read_confirmation.manual_reminder_sent',
    subject: { kind: publicationKind, id: row.id },
    changes: [{ table: intranetAnnouncement, id: asks.id, fields: [{ column: intranetAnnouncement.remindedVersionId, from: remindedVersionId, to: versionId }] }],
  });
  return { reminded };
});

export interface PrintableNotice {
  readonly id: Id;
  readonly title: string;
  readonly issuer: string | null;
  readonly publishedOn: LocalDate;
  readonly versionNumber: number;
  readonly locale: string;
  readonly bodyHtml: string;
  /** The short route the QR code points to; it asks for sign-in and carries no token. */
  readonly shortPath: string;
}

/** A common-area announcement as a printable notice: a reader who may see it; never an open. */
export const printableNotice = defineQuery('intranet.printableNotice', async (ctx, input: { id: Id; locale?: string | null }): Promise<PrintableNotice> => {
  const row = await findPublication(ctx, input.id);
  const space = await findSpace(ctx, row.spaceId);
  const decided = await canSee(ctx, await readerOf(ctx), row, { official: true, space });
  const asks = await asksRow(ctx, row.id);
  if (!decided.visible || !asks?.commonArea || row.publishedVersionId === null) {
    throw new HuvelaError('not_found', { params: { subject: 'publication' }, message: 'intranet: no printable notice' });
  }
  const versions = await versionsOf(ctx, row.id);
  const version = versions.find(item => item.id === row.publishedVersionId)!;
  if (version.showsChildren) throw new HuvelaError('not_found', { params: { subject: 'publication' }, message: 'intranet: no printable notice' });
  const variants = (await variantsOf(ctx, [version.id])).get(version.id) ?? [];
  const picked = pickVariant(variants, { locale: input.locale ?? null, authoritative: version.authoritativeLocale });
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  return {
    id: row.id,
    title: picked?.variant.title ?? '',
    issuer: issuer?.name ?? null,
    publishedOn: Instant.inZone(row.publishedAt!, TimeZone.utc).date,
    versionNumber: version.number,
    locale: picked?.variant.locale ?? version.authoritativeLocale,
    bodyHtml: picked?.variant.bodyHtml ?? '',
    shortPath: `/huvela/p/${row.id}`,
  };
});

/** The urgent safety alert of a published safety announcement : once, with a recorded reason. */
export const sendSafetyAlert = defineCommand('intranet.sendSafetyAlert', async (ctx, input: { id: Id; reason: string }): Promise<{ recipients: number }> => {
  if (!ctx.can(INTRANET_ALERT)) throw new HuvelaError('no_permission', { params: { permission: INTRANET_ALERT }, message: `intranet: needs ${INTRANET_ALERT}` });
  const reason = input.reason.trim();
  if (reason.length === 0) throw refuseConfirmation('invalid_input', 'reason_required', ['reason']);
  const row = await findPublication(ctx, input.id, { lock: true });
  if (row.lifecycle !== 'published' || row.category !== 'safety') throw refuseConfirmation('domain_rule_violated', 'alert_needs_published_safety');
  const asks = await asksRow(ctx, row.id);
  if (asks?.alertedAt) throw refuseConfirmation('domain_rule_violated', 'already_alerted');
  const space = await findSpace(ctx, row.spaceId);
  const reach = await reachOf(ctx, { space, audienceVersionId: row.audienceVersionId, on: intranetToday(ctx) });
  const recipients: { personId: Id }[] = [];
  for (const personId of reach.addressed) {
    if ((await canSee(ctx, await subjectOf(ctx, personId), row, { space })).visible) recipients.push({ personId });
  }
  const now = ctx.clock.now();
  const saved = asks
    ? (await ctx.tx.update(intranetAnnouncement).set({ alertedAt: now, alertReason: reason }).where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.id, asks.id))).returning())[0]!
    : (await ctx.tx.insert(intranetAnnouncement).values({ organizationId: ctx.organization.id, publicationId: row.id, alertedAt: now, alertReason: reason }).returning())[0]!;
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  const { title } = await titleOf(ctx, row, row.publishedVersionId!, null);
  if (recipients.length > 0) {
    await emit(ctx, {
      type: safetyAlertType,
      recipients,
      subject: { kind: publicationKind, id: row.id, legalEntityId: issuer?.legalEntityId ?? null },
      params: { title, issuer: issuer?.name ?? '' },
      key: `intranet.safety_alert:${row.id}`,
    });
  }
  await recordAuditEvent(ctx, {
    action: 'intranet.safety_alert.sent',
    subject: { kind: publicationKind, id: row.id, ...(issuer?.legalEntityId ? { legalEntityId: issuer.legalEntityId } : {}) },
    reason,
    changes: [{ table: intranetAnnouncement, id: saved.id, fields: [{ column: intranetAnnouncement.alertedAt, to: now }] }],
  });
  return { recipients: recipients.length };
});
