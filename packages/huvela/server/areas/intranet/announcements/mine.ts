/**
 * A reader's own Read Confirmation Requests: what the feed card, the Home card, the Inbox item and
 * the full view show the person about themselves, and "My confirmations".
 *
 * - `cardConfirmations`: per announcement, the reader's request of the version asked (its state,
 *   due date and the notice wording stamped on it), for the cards that lead to an open.
 * - `readerConfirmation`: the same for the full view, with the person's own state exactly as the
 *   manager sees it, their Attestation, the Acceptance of a linked policy and the working-time line.
 * - `pendingOf`: what the reader still has to confirm, by due date, for the feed, Home and the Inbox.
 * - `myConfirmations`: what I was asked to confirm, what I confirmed, and attestations about me.
 * - `holdsRequest`: the visibility rule's step 6 keeps a version readable for a worker asked to
 *   confirm it.
 */
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { acceptanceStates } from '../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, type LocalDate } from '../../../kernel/time';
import { linkedPersonOf } from '../../../kernel/access';
import { variantsOf } from '../publications/content';
import { pickVariant } from '../publications/domain/model';
import { intranetToday } from '../publications/kinds';
import { intranetIssuer, intranetPublication, intranetPublicationVersion } from '../publications/schema';
import { type AttestationState, type FollowUpRow, type RequestState, detailShown, followUpState } from './domain/followup';
import { type AcceptanceState, acceptanceStatesStandIn } from './ports';
import { attestedAmong, legalEntitiesOf, openedAmong, pausedAmong, reachAmong } from './requests';
import { detailCache, workingTimeLine } from './settings';
import {
  intranetAnnouncement, intranetAttestation, intranetAttestationSession, intranetReadConfirmation, intranetReadConfirmationRequest,
} from './schema';

/** What a card that leads to an open says about the reader's request. */
export interface CardConfirmation {
  readonly state: RequestState;
  readonly dueOn: LocalDate;
  /** The notice: the manager and the publishing team see whether the reader opened and confirmed it (else only confirmed). */
  readonly shared: boolean;
  /** A Policy Document is linked: they also see whether the reader accepted it. */
  readonly policyLinked: boolean;
}

/** The Acceptance states of a policy for some people, through the narrow port; nothing is stored. */
export async function acceptanceOf(ctx: OperationContext, policyId: Id, personIds: readonly Id[]): Promise<Readonly<Record<string, AcceptanceState>>> {
  if (personIds.length === 0) return {};
  const source = acceptanceStatesStandIn();
  return source ? source(ctx, { policyId, personIds }) : acceptanceStates(ctx, { policyId, personIds });
}

/** The reader's requests of the version asked, for some announcements. */
export async function cardConfirmations(ctx: OperationContext, personId: Id | null, publicationIds: readonly Id[]): Promise<Map<Id, CardConfirmation>> {
  const found = new Map<Id, CardConfirmation>();
  if (personId === null || publicationIds.length === 0) return found;
  const rows = await ctx.tx.select({ request: intranetReadConfirmationRequest, policyId: intranetAnnouncement.policyId }).from(intranetReadConfirmationRequest)
    .innerJoin(intranetAnnouncement, and(
      eq(intranetAnnouncement.organizationId, intranetReadConfirmationRequest.organizationId),
      eq(intranetAnnouncement.publicationId, intranetReadConfirmationRequest.publicationId),
      eq(intranetAnnouncement.basisVersionId, intranetReadConfirmationRequest.versionId),
    ))
    .where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.personId, personId),
      inArray(intranetReadConfirmationRequest.publicationId, [...new Set(publicationIds)]),
    ));
  for (const { request, policyId } of rows) {
    found.set(request.publicationId, { state: request.state, dueOn: request.dueOn, shared: request.openStateShared, policyLinked: policyId !== null });
  }
  return found;
}

/** Whether a Person holds a request for an announcement (any state): it keeps the version readable while a worker. */
export async function holdsRequest(ctx: OperationContext, personId: Id | null, publicationId: Id): Promise<boolean> {
  if (personId === null) return false;
  const [row] = await ctx.tx.select({ id: intranetReadConfirmationRequest.id }).from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.personId, personId),
    eq(intranetReadConfirmationRequest.publicationId, publicationId),
    ne(intranetReadConfirmationRequest.state, 'superseded'),
  )).limit(1);
  return row !== undefined;
}

/** The person's own request, as the full view shows it. */
export interface ReaderConfirmation {
  readonly requestId: Id;
  readonly version: number;
  readonly state: RequestState;
  readonly dueOn: LocalDate;
  readonly shared: boolean;
  /** The number of the version asked. */
  readonly versionNumber: number;
  readonly opened: boolean;
  /** The state the manager and the publishing team see, exactly. */
  readonly asSeen: FollowUpRow;
  /** An Attestation about the person for this version, standing or disputed. */
  readonly attestation: { readonly id: Id; readonly state: AttestationState; readonly heldOn: LocalDate } | null;
  /** The linked Policy Document and the person's Acceptance of its current version. */
  readonly policy: { readonly id: Id; readonly acceptance: AcceptanceState } | null;
  /** Ask to read and confirm during working hours (the Brazil pack's line). */
  readonly workingTimeLine: boolean;
}

/** How many people a version asks, for the "fewer than ten" rule. */
export async function addressedCount(ctx: OperationContext, versionId: Id): Promise<number> {
  const rows = await ctx.tx.select({ id: intranetReadConfirmationRequest.id }).from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, versionId),
    ne(intranetReadConfirmationRequest.state, 'superseded'),
  ));
  return rows.length;
}

/** The reader's request of an announcement's version asked, or `null` when they were not asked. */
export async function readerConfirmation(ctx: OperationContext, row: { readonly id: Id; readonly expiresAt: Instant | null }, personId: Id | null): Promise<ReaderConfirmation | null> {
  if (personId === null) return null;
  const [asks] = await ctx.tx.select().from(intranetAnnouncement)
    .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.publicationId, row.id)));
  if (!asks?.confirmationRequired || !asks.basisVersionId) return null;
  const [request] = await ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, asks.basisVersionId),
    eq(intranetReadConfirmationRequest.personId, personId),
  ));
  if (!request) return null;
  const today = intranetToday(ctx);
  const version = (await ctx.tx.select({ number: intranetPublicationVersion.number }).from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), eq(intranetPublicationVersion.id, request.versionId))))[0];
  const opened = (await openedAmong(ctx, request.versionId, [personId])).has(personId);
  const attested = (await attestedAmong(ctx, request.versionId, [personId])).has(personId);
  const expired = row.expiresAt !== null && !Instant.isAfter(row.expiresAt, ctx.clock.now());
  const entities = (await legalEntitiesOf(ctx, [personId], today)).get(personId) ?? (request.legalEntityId ? [request.legalEntityId] : []);
  const allowed = await detailCache(ctx, today)(entities);
  const asSeen = followUpState({
    request: request.state,
    shared: request.openStateShared,
    detail: detailShown({ addressed: await addressedCount(ctx, request.versionId), expired, allowed }),
    opened,
    attested,
    reach: (await reachAmong(ctx, [personId])).get(personId) ?? 'personal',
    paused: request.state === 'pending' && (await pausedAmong(ctx, [request], today)).has(personId),
  });
  const [attestation] = await ctx.tx.select({ id: intranetAttestation.id, state: intranetAttestation.state, heldOn: intranetAttestationSession.heldOn })
    .from(intranetAttestation)
    .innerJoin(intranetAttestationSession, and(eq(intranetAttestationSession.organizationId, intranetAttestation.organizationId), eq(intranetAttestationSession.id, intranetAttestation.sessionId)))
    .where(and(
      eq(intranetAttestation.organizationId, ctx.organization.id),
      eq(intranetAttestation.versionId, request.versionId),
      eq(intranetAttestation.personId, personId),
      ne(intranetAttestation.state, 'withdrawn'),
    ))
    .orderBy(desc(intranetAttestationSession.heldOn))
    .limit(1);
  const policy = asks.policyId ? { id: asks.policyId, acceptance: (await acceptanceOf(ctx, asks.policyId, [personId]))[personId] ?? 'not_required' } : null;
  return {
    requestId: request.id,
    version: request.version,
    state: request.state,
    dueOn: request.dueOn,
    shared: request.openStateShared,
    versionNumber: version?.number ?? 1,
    opened,
    asSeen,
    attestation: attestation ?? null,
    policy,
    workingTimeLine: request.legalEntityId ? await workingTimeLine(ctx, request.legalEntityId, today) : false,
  };
}

/** The reader's pending requests of live announcements, by due date then id. */
export async function pendingOf(ctx: OperationContext, personId: Id | null): Promise<{ publicationId: Id; requestId: Id; dueOn: LocalDate; shared: boolean; since: Instant }[]> {
  if (personId === null) return [];
  const rows = await ctx.tx.select({ request: intranetReadConfirmationRequest, expiresAt: intranetPublication.expiresAt })
    .from(intranetReadConfirmationRequest)
    .innerJoin(intranetPublication, and(eq(intranetPublication.organizationId, intranetReadConfirmationRequest.organizationId), eq(intranetPublication.id, intranetReadConfirmationRequest.publicationId)))
    .where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.personId, personId),
      eq(intranetReadConfirmationRequest.state, 'pending'),
      eq(intranetPublication.lifecycle, 'published'),
    ))
    .orderBy(asc(intranetReadConfirmationRequest.dueOn), asc(intranetReadConfirmationRequest.id));
  const now = ctx.clock.now();
  return rows
    .filter(item => item.expiresAt === null || Instant.isAfter(item.expiresAt, now))
    .map(item => ({ publicationId: item.request.publicationId, requestId: item.request.id, dueOn: item.request.dueOn, shared: item.request.openStateShared, since: item.request.createdAt }));
}

/** One line of the Home card "Needs your confirmation". */
export interface ConfirmationCardLine {
  /** The announcement. */
  readonly id: Id;
  readonly title: string;
  readonly issuer: string | null;
  readonly dueOn: LocalDate;
  /** The notice: the manager and the publishing team see whether the reader opened and confirmed it (else only confirmed). */
  readonly shared: boolean;
  /** A Policy Document is linked: they also see whether the reader accepted it. */
  readonly policyLinked: boolean;
}

/** How many lines the Home card shows; "My confirmations" lists the rest. */
export const CONFIRMATION_CARD_ITEMS = 3;

/** The Home card "Needs your confirmation": the reader's first pending requests by due date, and how many there are. */
export const confirmationCard = defineQuery('intranet.confirmationCard', async (ctx, input: { locale?: string | null }): Promise<{ items: ConfirmationCardLine[]; total: number }> => {
  const pending = await pendingOf(ctx, await linkedPersonOf(ctx));
  if (pending.length === 0) return { items: [], total: 0 };
  const first = pending.slice(0, CONFIRMATION_CARD_ITEMS);
  const rows = await ctx.tx.select({ request: intranetReadConfirmationRequest, issuer: intranetIssuer.name, policyId: intranetAnnouncement.policyId })
    .from(intranetReadConfirmationRequest)
    .innerJoin(intranetPublication, and(eq(intranetPublication.organizationId, intranetReadConfirmationRequest.organizationId), eq(intranetPublication.id, intranetReadConfirmationRequest.publicationId)))
    .innerJoin(intranetAnnouncement, and(eq(intranetAnnouncement.organizationId, intranetPublication.organizationId), eq(intranetAnnouncement.publicationId, intranetPublication.id)))
    .leftJoin(intranetIssuer, and(eq(intranetIssuer.organizationId, intranetPublication.organizationId), eq(intranetIssuer.id, intranetPublication.issuerId)))
    .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), inArray(intranetReadConfirmationRequest.id, first.map(item => item.requestId))));
  const names = await titles(ctx, rows.map(item => item.request.versionId), input.locale ?? null);
  const items = first.flatMap((item) => {
    const row = rows.find(entry => entry.request.id === item.requestId);
    if (!row) return [];
    return [{ id: item.publicationId, title: names.get(row.request.versionId) ?? '', issuer: row.issuer ?? null, dueOn: item.dueOn, shared: item.shared, policyLinked: row.policyId !== null }];
  });
  return { items, total: pending.length };
});

/** One line of "My confirmations". */
export interface MyConfirmationItem {
  readonly requestId: Id;
  readonly publicationId: Id;
  readonly title: string;
  readonly issuer: string | null;
  readonly state: RequestState;
  readonly dueOn: LocalDate;
  readonly shared: boolean;
  /** When I confirmed, and how: my own record, shown to me only. */
  readonly confirmed: { readonly at: Instant; readonly method: string; readonly versionNumber: number } | null;
  /** The announcement expired: it stays readable to me while I am a worker. */
  readonly expired: boolean;
}

export interface MyAttestationItem {
  readonly id: Id;
  readonly version: number;
  readonly publicationId: Id;
  readonly title: string;
  readonly heldOn: LocalDate;
  readonly place: string | null;
  readonly state: AttestationState;
  readonly disputeText: string | null;
}

export interface MyConfirmationsView {
  readonly pending: readonly MyConfirmationItem[];
  readonly done: readonly MyConfirmationItem[];
  readonly attestations: readonly MyAttestationItem[];
}

async function titles(ctx: OperationContext, versionIds: readonly Id[], locale: string | null): Promise<Map<Id, string>> {
  const found = new Map<Id, string>();
  if (versionIds.length === 0) return found;
  const versions = await ctx.tx.select().from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), inArray(intranetPublicationVersion.id, [...new Set(versionIds)])));
  const variants = await variantsOf(ctx, versionIds);
  for (const version of versions) {
    const picked = pickVariant(variants.get(version.id) ?? [], { locale, authoritative: version.authoritativeLocale });
    found.set(version.id, picked?.variant.title ?? '');
  }
  return found;
}

/** What I was asked to confirm, what I confirmed, and the attestations about me. */
export const myConfirmations = defineQuery('intranet.myConfirmations', async (ctx, input: { locale?: string | null }): Promise<MyConfirmationsView> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { pending: [], done: [], attestations: [] };
  const locale = input.locale ?? null;
  const rows = await ctx.tx.select({ request: intranetReadConfirmationRequest, publication: intranetPublication, confirmation: intranetReadConfirmation, issuer: intranetIssuer.name })
    .from(intranetReadConfirmationRequest)
    .innerJoin(intranetPublication, and(eq(intranetPublication.organizationId, intranetReadConfirmationRequest.organizationId), eq(intranetPublication.id, intranetReadConfirmationRequest.publicationId)))
    .leftJoin(intranetIssuer, and(eq(intranetIssuer.organizationId, intranetPublication.organizationId), eq(intranetIssuer.id, intranetPublication.issuerId)))
    .leftJoin(intranetReadConfirmation, and(eq(intranetReadConfirmation.organizationId, intranetReadConfirmationRequest.organizationId), eq(intranetReadConfirmation.requestId, intranetReadConfirmationRequest.id)))
    .where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.personId, personId),
      ne(intranetReadConfirmationRequest.state, 'superseded'),
      ne(intranetPublication.lifecycle, 'archived'),
    ))
    .orderBy(asc(intranetReadConfirmationRequest.dueOn), asc(intranetReadConfirmationRequest.id));
  const names = await titles(ctx, rows.map(item => item.request.versionId), locale);
  const shownIds = [...new Set(rows.flatMap(item => (item.confirmation ? [item.confirmation.versionId] : [])))];
  const shownVersions = shownIds.length > 0
    ? await ctx.tx.select({ id: intranetPublicationVersion.id, number: intranetPublicationVersion.number }).from(intranetPublicationVersion)
        .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), inArray(intranetPublicationVersion.id, shownIds)))
    : [];
  const now = ctx.clock.now();
  const items = rows.map(({ request, publication, confirmation, issuer }): MyConfirmationItem => ({
    requestId: request.id,
    publicationId: publication.id,
    title: names.get(request.versionId) ?? '',
    issuer: issuer ?? null,
    state: request.state,
    dueOn: request.dueOn,
    shared: request.openStateShared,
    confirmed: confirmation
      ? { at: confirmation.confirmedAt, method: confirmation.method, versionNumber: shownVersions.find(version => version.id === confirmation.versionId)?.number ?? 1 }
      : null,
    expired: publication.expiresAt !== null && !Instant.isAfter(publication.expiresAt, now),
  }));
  const attestations = await ctx.tx.select({ attestation: intranetAttestation, session: intranetAttestationSession })
    .from(intranetAttestation)
    .innerJoin(intranetAttestationSession, and(eq(intranetAttestationSession.organizationId, intranetAttestation.organizationId), eq(intranetAttestationSession.id, intranetAttestation.sessionId)))
    .where(and(eq(intranetAttestation.organizationId, ctx.organization.id), eq(intranetAttestation.personId, personId)))
    .orderBy(desc(intranetAttestationSession.heldOn), asc(intranetAttestation.id));
  const attestationTitles = await titles(ctx, attestations.map(item => item.session.versionId), locale);
  return {
    pending: items.filter(item => item.state === 'pending' && !item.expired),
    done: items.filter(item => item.state !== 'pending' || item.expired),
    attestations: attestations.map(({ attestation, session }) => ({
      id: attestation.id,
      version: attestation.version,
      publicationId: session.publicationId,
      title: attestationTitles.get(session.versionId) ?? '',
      heldOn: session.heldOn,
      place: session.place,
      state: attestation.state,
      disputeText: attestation.disputeText,
    })),
  };
});
