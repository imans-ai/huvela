/**
 * Processing Registry declarations of operation group `requests` of the `services` area:
 *
 * - `services.requests`: Service Requests, their drafts, Messages, deliveries and events. The
 *   content (answers, Replies, Internal Notes) is of the Service's Data Class, one of the classes a
 *   Service may declare; the rest names who asked, about whom and who answered (`employment`).
 *   Default basis: the contract. Disposal uses the item clock below, not person-wide erasure.
 *
 * The export returns every request the Person asked, is the subject of, or is the data subject of
 * (an "about" request the subject cannot see included), with all its Messages, Internal Notes
 * included for governance review: they are personal data.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import { recordAuditEvent } from '../../../kernel/audit';
import { eraseAttachedDocuments } from '../../../kernel/documents';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { defineItemClock, trackItem } from '../../../kernel/privacy';
import { discardResponse } from '../../../kernel/questionnaire';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { keepReportHistory } from '../desk/report';
import { SERVICE_DATA_CLASSES } from '../offer/domain/desk-service';
import { servicesServiceVersion } from '../offer/schema';
import { requestKind } from './kinds';
import { type RequestRow, servicesDeskLevelSettings, servicesIssuedLetter, servicesLetterIssuer, servicesMessage, servicesMessageDelivery, servicesOpinionRequest, servicesRating, servicesRequest, servicesRequestAttachment, servicesRequestDraft, servicesRequestEvent } from './schema';

async function exportRequests(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(servicesRequest).where(and(
    eq(servicesRequest.organizationId, ctx.organization.id),
    or(eq(servicesRequest.requesterPersonId, personId), eq(servicesRequest.subjectPersonId, personId), eq(servicesRequest.dataSubjectPersonId, personId)),
  ));
  const ids = rows.map(row => row.id);
  const messages = ids.length === 0
    ? []
    : await ctx.tx.select().from(servicesMessage).where(and(eq(servicesMessage.organizationId, ctx.organization.id), inArray(servicesMessage.requestId, ids)));
  const drafts = await ctx.tx.select().from(servicesRequestDraft)
    .where(and(eq(servicesRequestDraft.organizationId, ctx.organization.id), eq(servicesRequestDraft.personId, personId)));
  const attachments = ids.length === 0
    ? []
    : await ctx.tx.select().from(servicesRequestAttachment)
        .where(and(eq(servicesRequestAttachment.organizationId, ctx.organization.id), inArray(servicesRequestAttachment.requestId, ids)));
  const letters = ids.length === 0
    ? []
    : await ctx.tx.select().from(servicesIssuedLetter)
        .where(and(eq(servicesIssuedLetter.organizationId, ctx.organization.id), inArray(servicesIssuedLetter.requestId, ids)));
  const ratings = ids.length === 0
    ? []
    : await ctx.tx.select().from(servicesRating)
        .where(and(eq(servicesRating.organizationId, ctx.organization.id), inArray(servicesRating.requestId, ids)));
  const opinions = await ctx.tx.select().from(servicesOpinionRequest).where(and(
    eq(servicesOpinionRequest.organizationId, ctx.organization.id),
    or(eq(servicesOpinionRequest.askedPersonId, personId), ids.length > 0 ? inArray(servicesOpinionRequest.requestId, ids) : undefined),
  ));
  return {
    requests: rows.map(row => ({ ...row, messages: messages.filter(message => message.requestId === row.id), ratings: ratings.filter(rating => rating.requestId === row.id) })),
    drafts,
    attachments,
    issuedLetters: letters.filter(letter => rows.some(row => row.id === letter.requestId && row.dataSubjectPersonId === personId)),
    opinions,
  };
}

async function disposeRequest(ctx: CommandContext, id: Id) {
  const org = ctx.organization.id;
  const where = and(eq(servicesRequest.organizationId, org), eq(servicesRequest.id, id));
  const [row] = await ctx.tx.select().from(servicesRequest).where(where).for('update');
  if (!row) return;
  await keepReportHistory(ctx, row);
  const attachments = await ctx.tx.select({ documentId: servicesRequestAttachment.documentId }).from(servicesRequestAttachment)
    .where(and(eq(servicesRequestAttachment.organizationId, org), eq(servicesRequestAttachment.requestId, id)));
  if (attachments.length) await eraseAttachedDocuments(ctx, { subjectKind: requestKind, subjectIds: [id], documentIds: attachments.map(item => item.documentId) });
  for (const table of [servicesRating, servicesOpinionRequest, servicesIssuedLetter, servicesRequestAttachment, servicesMessageDelivery, servicesMessage, servicesRequestEvent]) {
    const removed = await ctx.tx.delete(table).where(and(eq(table.organizationId, org), eq(table.requestId, id))).returning({ id: table.id });
    if (removed.length) await recordAuditEvent(ctx, { action: 'services.request.evidence_disposed', subject: { kind: requestKind, id },
      changes: removed.map(entry => ({ table, id: entry.id, fields: [table.id] })) });
  }
  for (const column of ['followUpOf', 'mergedInto'] as const) {
    const changed = await ctx.tx.update(servicesRequest).set({ [column]: null }).where(and(eq(servicesRequest.organizationId, org), eq(servicesRequest[column], id)))
      .returning({ id: servicesRequest.id });
    if (changed.length) await recordAuditEvent(ctx, { action: 'services.request.links_cleared', subject: { kind: requestKind, id },
      changes: changed.map(entry => ({ table: servicesRequest, id: entry.id, fields: [servicesRequest[column]] })) });
  }
  await ctx.tx.delete(servicesRequest).where(where);
  // `discardResponse` owns a disposal scope of its own. Keep it after the immutable Services deletes.
  if (row.admissionId) {
    const [version] = await ctx.tx.select({ collectionId: servicesServiceVersion.collectionId }).from(servicesServiceVersion).where(and(
      eq(servicesServiceVersion.organizationId, org), eq(servicesServiceVersion.id, row.intakeVersionId ?? row.serviceVersionId),
    ));
    if (version) await discardResponse(ctx, { collectionId: version.collectionId, personId: row.requesterPersonId,
      about: { kind: requestKind, id }, reason: 'services.requests.retention_expired' });
  }
  await recordAuditEvent(ctx, { action: 'services.request.disposed', subject: { kind: requestKind, id },
    changes: [{ table: servicesRequest, id, fields: [servicesRequest.id] }] });
}

export const requestRetention = defineItemClock({
  key: 'services.request_retention', activity: 'services.requests', itemKind: requestKind, triggers: [{ field: 'disposableOn', afterDays: 0 }],
  dispose: (ctx, { item }) => disposeRequest(ctx, item.id),
});

export async function trackRequestRetention(ctx: CommandContext, row: RequestRow) {
  const terminal = row.closedAt ?? row.cancelledAt;
  if (!terminal) return;
  const relationship = row.dataSubjectRelationshipId ? await people(ctx).employment(ctx, { relationshipId: row.dataSubjectRelationshipId }) : null;
  const closed = Instant.inZone(terminal, TimeZone.utc).date;
  const floor = LocalDate.addYears(closed, 1);
  const cap = LocalDate.addYears(closed, 5);
  const ended = relationship?.end ? LocalDate.addYears(relationship.end, 2) : cap;
  const due = ended < floor ? floor : ended < cap ? ended : cap;
  // These cases need a validated health floor or governance release before any destruction.
  const preserved = row.dataClass === 'health_occupational' || row.dataClass === 'disciplinary' || row.resolutionCode === 'referred';
  await trackItem(ctx, { clock: requestRetention, item: { kind: requestKind, id: row.id }, legalEntityId: row.legalEntityId,
    personIds: [row.requesterPersonId, row.dataSubjectPersonId], fields: { disposableOn: preserved ? null : due } });
  if (!row.retentionTracked) {
    await ctx.tx.update(servicesRequest).set({ retentionTracked: true }).where(and(eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.id, row.id)));
    await recordAuditEvent(ctx, { action: 'services.request.retention_tracked', subject: { kind: requestKind, id: row.id },
      changes: [{ table: servicesRequest, id: row.id, fields: [servicesRequest.retentionTracked] }] });
  }
}

export async function trackEndedServiceRequests(ctx: CommandContext, relationshipId: Id) {
  const rows = await ctx.tx.select().from(servicesRequest).where(and(
    eq(servicesRequest.organizationId, ctx.organization.id), eq(servicesRequest.dataSubjectRelationshipId, relationshipId),
    or(eq(servicesRequest.state, 'closed'), eq(servicesRequest.state, 'cancelled')),
  ));
  for (const row of rows) await trackRequestRetention(ctx, row);
}

export const privacy = [
  {
    activity: 'services.requests',
    purposeKey: 'huvela.services.requests.privacy.requests',
    dataClasses: [...SERVICE_DATA_CLASSES],
    tables: [servicesRequest, servicesRequestDraft, servicesMessage, servicesMessageDelivery, servicesRequestEvent, servicesRating, servicesDeskLevelSettings, servicesOpinionRequest, servicesRequestAttachment, servicesIssuedLetter],
    legalBasis: 'contract',
    retention: 'services.requests',
    export: exportRequests,
  },
  {
    activity: 'services.letter_issuers',
    purposeKey: 'huvela.services.letters.privacy_issuers',
    dataClasses: ['employment'],
    tables: [servicesLetterIssuer],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
