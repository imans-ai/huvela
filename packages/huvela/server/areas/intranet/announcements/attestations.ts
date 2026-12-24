/**
 * "Told in person" (ADR 0142): an Attestation is a supervisor's record that named people were told
 * about an announcement in person. It never closes a Read Confirmation Request and is never added
 * into confirmed: the request stays pending, shows "told in person", gets no reminders while the
 * Attestation stands, and can still be confirmed personally.
 *
 * - `recordAttestation(ctx, { publicationId, heldOn, place?, locale, personIds, documentId? })`:
 *   `huvela.intranet.attest`; the people are ticked one by one, each a current direct report of the
 *   attester or inside the attester's Grant population, never the attester; each still pending.
 *   A person who was away that day is flagged as an anomaly. Each person is notified.
 * - `disputeAttestation(ctx, { id, text })`: the person disputes it; it stops counting.
 * - `withdrawAttestation(ctx, { id })`: whoever recorded it withdraws it; it stops counting.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf, population } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { LocalDate } from '../../../kernel/time';
import { absenceOverlays } from '../../people';
import { findPublication } from '../publications/announcements';
import { isVariantLocale } from '../publications/domain/model';
import { intranetToday, publicationKind } from '../publications/kinds';
import { versionsOf, variantsOf } from '../publications/content';
import { outsideFollowUp, refuseConfirmation } from './errors';
import { currentDirectReports } from './followup';
import { INTRANET_ATTEST, attestationKind, attestationSessionKind } from './kinds';
import { asksRow } from './settings';
import { intranetAttestation, intranetAttestationSession, intranetReadConfirmationRequest } from './schema';
import { attestationRecordedType } from './signals';

/** The most people one session may name: they are ticked one by one, never a whole Audience. */
export const ATTESTATION_MAX_PEOPLE = 60;

export interface RecordAttestationInput {
  readonly publicationId: Id;
  readonly heldOn: LocalDate;
  readonly place?: string | null;
  /** The language the announcement was told in. */
  readonly locale: string;
  readonly personIds: readonly Id[];
  /** A scan of the attendance sheet, stored as a Document. */
  readonly documentId?: Id | null;
}

const recorder = (ctx: CommandContext) => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);

async function awayThatDay(ctx: CommandContext, relationshipIds: readonly Id[], date: LocalDate): Promise<Set<Id>> {
  const away = new Set<Id>();
  if (relationshipIds.length === 0) return away;
  for (const overlay of absenceOverlays()) {
    for (const [id, absence] of await overlay.away(ctx, { relationshipIds, date })) if (absence.coverage === 'full_day') away.add(id);
  }
  return away;
}

/** Records a "told in person" session for named people. */
export const recordAttestation = defineCommand('intranet.recordAttestation', async (ctx, input: RecordAttestationInput): Promise<{ id: Id; attested: number }> => {
  if (!ctx.can(INTRANET_ATTEST)) throw new HuvelaError('no_permission', { params: { permission: INTRANET_ATTEST }, message: `intranet: needs ${INTRANET_ATTEST}` });
  const row = await findPublication(ctx, input.publicationId);
  const asks = await asksRow(ctx, row.id);
  if (!asks?.confirmationRequired || !asks.basisVersionId) throw refuseConfirmation('domain_rule_violated', 'confirmation_not_required');
  const people = [...new Set(input.personIds)];
  if (people.length === 0) throw refuseConfirmation('invalid_input', 'people_required', ['personIds']);
  if (people.length > ATTESTATION_MAX_PEOPLE) throw refuseConfirmation('invalid_input', 'too_many_people', ['personIds'], { max: ATTESTATION_MAX_PEOPLE });
  const today = intranetToday(ctx);
  if (LocalDate.isAfter(input.heldOn, today)) throw refuseConfirmation('invalid_input', 'held_in_future', ['heldOn']);
  const locale = input.locale.toLowerCase();
  if (!isVariantLocale(locale)) throw refuseConfirmation('invalid_input', 'unknown_locale', ['locale']);
  const attester = await linkedPersonOf(ctx);
  if (attester !== null && people.includes(attester)) throw outsideFollowUp('not_for_yourself');

  const requests = await ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, asks.basisVersionId),
    inArray(intranetReadConfirmationRequest.personId, people),
  ));
  const reports = new Set(await currentDirectReports(ctx));
  const where = await population(ctx, {
    capability: INTRANET_ATTEST,
    subject: { person: intranetReadConfirmationRequest.personId, relationship: intranetReadConfirmationRequest.relationshipId, legalEntity: intranetReadConfirmationRequest.legalEntityId },
  });
  const inGrant = new Set((await ctx.tx.select({ personId: intranetReadConfirmationRequest.personId }).from(intranetReadConfirmationRequest).where(and(
    eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
    eq(intranetReadConfirmationRequest.versionId, asks.basisVersionId),
    inArray(intranetReadConfirmationRequest.personId, people),
    where,
  ))).map(item => item.personId));
  for (const [index, personId] of people.entries()) {
    const request = requests.find(item => item.personId === personId);
    if (!reports.has(personId) && !inGrant.has(personId)) throw outsideFollowUp('not_your_report');
    if (!request) throw refuseConfirmation('domain_rule_violated', 'not_asked', ['personIds', String(index)]);
    if (request.state !== 'pending') throw refuseConfirmation('domain_rule_violated', 'not_pending', ['personIds', String(index)]);
  }
  const versions = await versionsOf(ctx, row.id);
  const shownVersion = versions.find(item => item.id === row.publishedVersionId) ?? versions.find(item => item.id === asks.basisVersionId)!;
  const away = await awayThatDay(ctx, requests.flatMap(item => (item.relationshipId ? [item.relationshipId] : [])), input.heldOn);
  const [session] = await ctx.tx.insert(intranetAttestationSession).values({
    organizationId: ctx.organization.id,
    publicationId: row.id,
    versionId: asks.basisVersionId,
    locale,
    heldOn: input.heldOn,
    place: input.place?.trim() || null,
    attesterPersonId: attester,
    recordedBy: recorder(ctx),
    documentId: input.documentId ?? null,
  }).returning();
  const rows = await ctx.tx.insert(intranetAttestation).values(people.map((personId) => {
    const request = requests.find(item => item.personId === personId)!;
    return {
      organizationId: ctx.organization.id,
      sessionId: session!.id,
      publicationId: row.id,
      versionId: asks.basisVersionId!,
      personId,
      anomaly: request.relationshipId !== null && away.has(request.relationshipId),
    };
  })).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.attestation.recorded',
    subject: { kind: attestationSessionKind, id: session!.id },
    changes: [
      { table: intranetAttestationSession, id: session!.id, fields: [intranetAttestationSession.heldOn, intranetAttestationSession.publicationId] },
      ...rows.map(item => ({ table: intranetAttestation, id: item.id, fields: [intranetAttestation.personId, intranetAttestation.state] })),
    ],
  });
  const variants = (await variantsOf(ctx, [shownVersion.id])).get(shownVersion.id) ?? [];
  const title = (variants.find(variant => variant.locale === shownVersion.authoritativeLocale) ?? variants[0])?.title ?? '';
  await emit(ctx, {
    type: attestationRecordedType,
    recipients: people.map(personId => ({ personId })),
    subject: { kind: publicationKind, id: row.id },
    params: { title, heldOn: input.heldOn },
    key: `intranet.attested:${session!.id}`,
  });
  return { id: session!.id, attested: rows.length };
});

async function findAttestation(ctx: CommandContext, id: Id) {
  const [attestation] = await ctx.tx.select().from(intranetAttestation)
    .where(and(eq(intranetAttestation.organizationId, ctx.organization.id), eq(intranetAttestation.id, id))).for('update');
  if (!attestation) throw new HuvelaError('not_found', { params: { subject: 'attestation' }, message: 'intranet: no attestation' });
  const [session] = await ctx.tx.select().from(intranetAttestationSession)
    .where(and(eq(intranetAttestationSession.organizationId, ctx.organization.id), eq(intranetAttestationSession.id, attestation.sessionId)));
  return { attestation, session: session! };
}

/** The person disputes an Attestation about them (send its version). */
export const disputeAttestation = defineCommand('intranet.disputeAttestation', async (ctx, input: { id: Id; text: string }): Promise<{ id: Id; version: number }> => {
  const { attestation } = await findAttestation(ctx, input.id);
  if (attestation.personId !== await linkedPersonOf(ctx)) throw outsideFollowUp('not_your_attestation');
  ctx.expectVersion(attestation.version);
  if (attestation.state !== 'standing') throw refuseConfirmation('domain_rule_violated', 'attestation_not_standing');
  const text = input.text.trim();
  if (text.length === 0) throw refuseConfirmation('invalid_input', 'dispute_text_required', ['text']);
  const [saved] = await ctx.tx.update(intranetAttestation).set({ state: 'disputed', disputeText: text, version: attestation.version + 1 })
    .where(and(eq(intranetAttestation.organizationId, ctx.organization.id), eq(intranetAttestation.id, attestation.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.attestation.disputed',
    subject: { kind: attestationKind, id: attestation.id, personId: attestation.personId },
    changes: [{ table: intranetAttestation, id: attestation.id, fields: [{ column: intranetAttestation.state, from: 'standing', to: 'disputed' }, intranetAttestation.disputeText] }],
  });
  return { id: saved!.id, version: saved!.version };
});

/** Whoever recorded the session withdraws an Attestation from it (send its version). */
export const withdrawAttestation = defineCommand('intranet.withdrawAttestation', async (ctx, input: { id: Id }): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(INTRANET_ATTEST)) throw new HuvelaError('no_permission', { params: { permission: INTRANET_ATTEST }, message: `intranet: needs ${INTRANET_ATTEST}` });
  const { attestation, session } = await findAttestation(ctx, input.id);
  if (session.recordedBy !== recorder(ctx)) throw outsideFollowUp('not_the_attester');
  ctx.expectVersion(attestation.version);
  if (attestation.state === 'withdrawn') throw refuseConfirmation('domain_rule_violated', 'attestation_withdrawn');
  const [saved] = await ctx.tx.update(intranetAttestation).set({ state: 'withdrawn', version: attestation.version + 1 })
    .where(and(eq(intranetAttestation.organizationId, ctx.organization.id), eq(intranetAttestation.id, attestation.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.attestation.withdrawn',
    subject: { kind: attestationKind, id: attestation.id, personId: attestation.personId },
    changes: [{ table: intranetAttestation, id: attestation.id, fields: [{ column: intranetAttestation.state, from: attestation.state, to: 'withdrawn' }] }],
  });
  return { id: saved!.id, version: saved!.version };
});
