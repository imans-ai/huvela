/**
 * Opening and confirming (ADR 0142 as amended).
 *
 * - `openAnnouncement(ctx, { id, locale?, noticeShown? })`: the full view of an announcement. It is
 *   the only thing that counts as opening: it records the first open of the version asked, as a
 *   date, for an addressed reader who is not its author or one of its publishers, and increments
 *   the opened counter. A reader whose request tells the manager and the publishing team about
 *   opens must have been shown the notice first (`noticeShown`), on a card that carried it or on
 *   the interstitial of a direct link. The command is an Unattributed Source: its Audit Event says
 *   an announcement was opened and names nobody, because no date or instant of a person's opening
 *   may be kept for anyone but the person.
 * - `confirmReading(ctx, { publicationId, version, variant, locale?, worker? })`: the reader
 *   confirms the version asked, or a minor correction of it, recording the version and language
 *   variant shown, whether it was a fallback, the instant and the method: `personal`, or `kiosk`
 *   with the Device when an enrolled kiosk presents the worker's PIN (`./kiosk.ts`). It is not an
 *   Acceptance, not Evidence and never a consent.
 */
import { and, eq, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import type { Refusal } from '../../../kernel/devices';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { cancel } from '../../../kernel/scheduler';
import { findSpace } from '../spaces/spaces';
import { authorityOver, findPublication } from '../publications/announcements';
import { variantsOf, versionsOf } from '../publications/content';
import { findIssuer } from '../publications/issuers';
import { intranetToday, publicationKind } from '../publications/kinds';
import { type PublicationView, publication } from '../publications/reads';
import { type Subject, canSee, readerOf } from '../publications/visibility';
import { refuseConfirmation } from './errors';
import { type KioskWorker, kioskReader } from './kiosk';
import { readConfirmationRequestKind } from './kinds';
import { type ReaderConfirmation, readerConfirmation } from './mine';
import { isAddressed } from './requests';
import { asksRow } from './settings';
import { intranetAnnouncementOpen, intranetReadConfirmation, intranetReadConfirmationRequest, intranetReadershipCounter } from './schema';
import { confirmationReminderWork } from './signals';

export interface OpenAnnouncementInput {
  readonly id: Id;
  readonly locale?: string | null;
  /** The reader was shown the notice before the body: on the card they came from, or on the interstitial. */
  readonly noticeShown?: boolean;
}

export interface OpenedAnnouncement {
  readonly publication: PublicationView;
  /** Whether this call recorded a first open (never told to anyone but the reader). */
  readonly recorded: boolean;
}

/** The full view of an announcement, recording the reader's first open of the version asked. */
const trackedOpen = defineCommand('intranet.openAnnouncement', async (ctx, input: OpenAnnouncementInput): Promise<OpenedAnnouncement> => {
  const view = await publication(ctx, { id: input.id, locale: input.locale ?? null });
  const row = await findPublication(ctx, input.id);
  const personId = await linkedPersonOf(ctx);
  const before: ReaderConfirmation | null = view.readConfirmation;
  if (before && before.state === 'pending' && before.shared && !before.opened && input.noticeShown !== true) {
    throw refuseConfirmation('domain_rule_violated', 'notice_not_shown', ['noticeShown']);
  }
  let recorded = false;
  const changes: AuditChange[] = [];
  const space = await findSpace(ctx, row.spaceId);
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  const publisher = issuer !== null && await authorityOver(ctx, space, issuer) !== null;
  if (personId !== null && row.authorPersonId !== personId && !publisher) {
    const subject = await readerOf(ctx);
    const addressed = before !== null || await isAddressed(ctx, subject, row, space);
    const versionId = (await asksRow(ctx, row.id))?.basisVersionId ?? row.publishedVersionId;
    if (addressed && versionId) {
      const inserted = await ctx.tx.insert(intranetAnnouncementOpen).values({
        organizationId: ctx.organization.id,
        publicationId: row.id,
        versionId,
        personId,
        firstOpenedOn: intranetToday(ctx),
      }).onConflictDoNothing().returning({ id: intranetAnnouncementOpen.id });
      if (inserted[0]) {
        recorded = true;
        const [counter] = await ctx.tx.insert(intranetReadershipCounter).values({ organizationId: ctx.organization.id, publicationId: row.id, versionId, opened: 1 })
          .onConflictDoUpdate({
            target: [intranetReadershipCounter.organizationId, intranetReadershipCounter.versionId],
            set: { opened: sql`${intranetReadershipCounter.opened} + 1` },
          })
          .returning({ id: intranetReadershipCounter.id });
        // The rows are named, never the date or the person: the event itself is unattributed.
        changes.push({ table: intranetAnnouncementOpen, id: inserted[0].id, fields: [intranetAnnouncementOpen.firstOpenedOn] });
        if (counter) changes.push({ table: intranetReadershipCounter, id: counter.id, fields: [intranetReadershipCounter.opened] });
      }
    }
  }
  // Names nobody (an Unattributed Source): the person's opening is kept as a date for them alone.
  await recordAuditEvent(ctx, { action: 'intranet.announcement.opened', subject: { kind: publicationKind, id: row.id }, reason: recorded ? 'first_open' : 'seen_again', changes });
  const after = recorded && before ? await readerConfirmation(ctx, row, personId) : before;
  return { publication: { ...view, readConfirmation: after }, recorded };
});

const untrackedOpen = defineQuery('intranet.untrackedOpen', async (ctx, input: OpenAnnouncementInput): Promise<OpenedAnnouncement | null> => {
  const row = await findPublication(ctx, input.id);
  const space = await findSpace(ctx, row.spaceId);
  if (space.kind !== 'representatives_board' && space.kind !== 'welcome') return null;
  return { publication: await publication(ctx, input), recorded: false };
});

/** Board and Welcome opens are pure reads, with no audit or readership footprint. */
export const openAnnouncement = Object.assign(async (...args: Parameters<typeof trackedOpen>) =>
  await untrackedOpen(args[0], args[1]) ?? trackedOpen(...args), { operation: trackedOpen.operation, kind: trackedOpen.kind });

export interface ConfirmReadingInput {
  readonly publicationId: Id;
  /** The number of the version shown. */
  readonly version: number;
  /** The language of the variant shown. */
  readonly variant: string;
  /** The reader's interface language: a variant in another one was a fallback. */
  readonly locale?: string | null;
  /**
   * At an enrolled kiosk only: the worker's identifier and PIN, presented again with the
   * confirmation. The device principal confirms for the worker the ceremony identifies.
   */
  readonly worker?: KioskWorker | null;
}

/** The confirmation recorded, or, at a kiosk, why the identification ceremony refused. */
export type ConfirmReadingResult
  = | { readonly state: 'confirmed'; readonly version: number }
    | (Refusal & { readonly state: 'refused' });

/**
 * The reader confirms the version asked (or a minor correction of it): the Host User's linked
 * Person with the method `personal`, or, with `worker`, the worker a kiosk enrolled for the Read
 * Confirmation identifies, with the method `kiosk` and the Device. At a kiosk the confirmation also
 * records the first open of the version (on a kiosk, a confirmation implies an open).
 */
export const confirmReading = defineCommand('intranet.confirmReading', async (ctx, input: ConfirmReadingInput): Promise<ConfirmReadingResult> => {
  let personId: Id | null;
  let subject: Subject;
  let deviceId: Id | null = null;
  if (input.worker) {
    const reader = await kioskReader(ctx, input.worker);
    if ('outcome' in reader) return { ...reader, state: 'refused' };
    personId = reader.personId;
    subject = reader.subject;
    deviceId = reader.deviceId;
  }
  else {
    personId = await linkedPersonOf(ctx);
    subject = await readerOf(ctx);
  }
  if (personId === null) throw new HuvelaError('not_found', { params: { subject: 'publication' }, message: 'intranet: no reader' });
  const row = await findPublication(ctx, input.publicationId);
  const space = await findSpace(ctx, row.spaceId);
  if (!(await canSee(ctx, subject, row, { official: true, space })).visible) throw new HuvelaError('not_found', { params: { subject: 'publication' }, message: 'intranet: not visible' });
  const asks = await asksRow(ctx, row.id);
  if (!asks?.confirmationRequired || !asks.basisVersionId) throw refuseConfirmation('domain_rule_violated', 'confirmation_not_required');
  const [request] = await ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, asks.basisVersionId),
    eq(intranetReadConfirmationRequest.personId, personId),
  )).for('update');
  if (!request) throw refuseConfirmation('domain_rule_violated', 'not_asked');
  ctx.expectVersion(request.version);
  if (request.state !== 'pending') throw refuseConfirmation('domain_rule_violated', request.state === 'confirmed' ? 'already_confirmed' : 'request_closed');
  const versions = await versionsOf(ctx, row.id);
  const basis = versions.find(item => item.id === asks.basisVersionId)!;
  const published = versions.find(item => item.id === row.publishedVersionId)!;
  const shown = versions.find(item => item.number === input.version);
  // Between the version asked and the one readers get, every version is a minor correction.
  if (!shown || shown.number < basis.number || shown.number > published.number) throw refuseConfirmation('domain_rule_violated', 'version_changed', ['version']);
  const variant = input.variant.toLowerCase();
  const variants = (await variantsOf(ctx, [shown.id])).get(shown.id) ?? [];
  if (!variants.some(item => item.locale === variant)) throw refuseConfirmation('invalid_input', 'unknown_variant', ['variant']);
  const now = ctx.clock.now();
  const [confirmation] = await ctx.tx.insert(intranetReadConfirmation).values({
    organizationId: ctx.organization.id,
    requestId: request.id,
    versionId: shown.id,
    locale: variant,
    fallback: input.locale ? input.locale.toLowerCase() !== variant : false,
    confirmedAt: now,
    method: deviceId ? 'kiosk' : 'personal',
    deviceId,
  }).returning();
  await ctx.tx.update(intranetReadConfirmationRequest).set({ state: 'confirmed', closedAt: now, version: request.version + 1 })
    .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), eq(intranetReadConfirmationRequest.id, request.id)));
  for (const round of [1, 2]) await cancel(ctx, confirmationReminderWork, { key: `remind:${request.id}:${round}` });
  const changes: AuditChange[] = [
    { table: intranetReadConfirmationRequest, id: request.id, fields: [{ column: intranetReadConfirmationRequest.state, from: 'pending', to: 'confirmed' }] },
    { table: intranetReadConfirmation, id: confirmation!.id, fields: [intranetReadConfirmation.versionId, intranetReadConfirmation.method] },
  ];
  if (deviceId) changes.push(...await kioskOpen(ctx, row.id, request.versionId, personId));
  await recordAuditEvent(ctx, {
    action: 'intranet.read_confirmation.confirmed',
    subject: { kind: readConfirmationRequestKind, id: request.id, personId, ...(request.legalEntityId ? { legalEntityId: request.legalEntityId } : {}) },
    ...(deviceId ? { reason: 'kiosk' } : {}),
    changes,
  });
  return { state: 'confirmed', version: request.version + 1 };
});

/**
 * The first open a kiosk confirmation implies, with the opened counter, unless the person opened
 * the version before. Answers the changes for the confirmation's audit event.
 */
async function kioskOpen(ctx: CommandContext, publicationId: Id, versionId: Id, personId: Id): Promise<AuditChange[]> {
  const inserted = await ctx.tx.insert(intranetAnnouncementOpen).values({
    organizationId: ctx.organization.id,
    publicationId,
    versionId,
    personId,
    firstOpenedOn: intranetToday(ctx),
  }).onConflictDoNothing().returning({ id: intranetAnnouncementOpen.id });
  if (!inserted[0]) return [];
  const [counter] = await ctx.tx.insert(intranetReadershipCounter).values({ organizationId: ctx.organization.id, publicationId, versionId, opened: 1 })
    .onConflictDoUpdate({
      target: [intranetReadershipCounter.organizationId, intranetReadershipCounter.versionId],
      set: { opened: sql`${intranetReadershipCounter.opened} + 1` },
    })
    .returning({ id: intranetReadershipCounter.id });
  const changes: AuditChange[] = [{ table: intranetAnnouncementOpen, id: inserted[0].id, fields: [intranetAnnouncementOpen.firstOpenedOn] }];
  if (counter) changes.push({ table: intranetReadershipCounter, id: counter.id, fields: [intranetReadershipCounter.opened] });
  return changes;
}
