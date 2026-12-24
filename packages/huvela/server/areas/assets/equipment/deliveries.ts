/**
 * Deliveries and Custody (ADR 0084). One act of delivery covers several items for one holder: each
 * item opens a Custody with the condition it left in, its accessories and an expected return. A
 * relationship holder gets one Term of Responsibility per Delivery: a generated, issued Document
 * listing every item, and an Acceptance asked of the holder at the built-in level. The Delivery
 * stands before the term is accepted (the open Acceptance keeps the Journey Action open); a holder
 * without a login signs a printout the Custodian stores (`storeSignedTerm`).
 *
 * Needs `huvela.assets.manage` over the holder; the Documents need `huvela.documents.manage` for the
 * `employment` class over the holder (the Custodian profile carries it).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type DocumentFile, acceptanceStatus, recordOnBehalfFor, requestAcceptance, requestAcceptanceFor, storeDocument, storeDocumentFor } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { publish } from '../../../kernel/outbox';
import { Instant, type LocalDate } from '../../../kernel/time';
import { readAboutHolders } from './access';
import { type Condition, CONDITIONS, canDeliver } from './domain/model';
import { type DocumentItem, languageFor, renderTerm } from './domain/documents';
import { noPermission, notFound, refuse } from './errors';
import { deliveryRecorded } from './events';
import { type Holder, type HolderInput, authorizeHolder, legalEntityFacts, placementFacts, relationshipAnchors, resolveHolder } from './holders';
import { findAsset, findAssetType, setAssetState } from './inventory';
import { ASSETS_MANAGE, ASSETS_VIEW, CUSTODY_RETENTION, DOCUMENT_TYPES, assetKind, assetsToday, custodyKind, deliveryKind } from './kinds';
import { findProvision, markDelivered } from './provisions';
import { assetsCustody, assetsDelivery } from './schema';
import { actorId, text } from './shared';

export type DeliveryRow = typeof assetsDelivery.$inferSelect;
export type CustodyRow = typeof assetsCustody.$inferSelect;

export const deliverySubject = (row: Pick<DeliveryRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: deliveryKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

export const custodySubject = (row: Pick<CustodyRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: custodyKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

/** One item of a Delivery: an Asset (individual), or an Asset Type and quantity; optionally the Provision line it fills. */
export interface DeliveryLineInput {
  readonly provisionId?: Id | null;
  readonly assetId?: Id | null;
  readonly assetTypeId?: Id | null;
  readonly quantity?: number | null;
  readonly conditionOut: Condition;
  readonly accessories?: string | null;
  readonly expectedReturn?: LocalDate | null;
  /** Photographs and other evidence already stored as Documents. */
  readonly evidenceDocumentIds?: readonly Id[];
}

export interface RecordDeliveryInput {
  readonly holder: HolderInput;
  readonly lines: readonly DeliveryLineInput[];
  readonly place?: string | null;
  /** When it was handed over; default now. */
  readonly deliveredAt?: Instant | null;
  /** Correcting catalogue ownership preserves the date of the original hand-over. */
  readonly reason?: 'recatalogued';
  /** The unified counter asks the worker to acknowledge receipt even for term-optional types. */
  readonly acknowledgeReceipt?: boolean;
}

export interface DeliveryResult {
  readonly deliveryId: Id;
  readonly custodyIds: readonly Id[];
  readonly termDocumentId: Id | null;
  readonly termRequestId: Id | null;
}

interface PreparedLine {
  readonly input: DeliveryLineInput;
  readonly assetTypeId: Id;
  readonly assetId: Id | null;
  readonly quantity: number;
  readonly item: DocumentItem;
  readonly termRequired: boolean;
}

/**
 * Writes a Delivery, its Custodies and its term, with the audit events and the event; the
 * command, the carry-over and the demo seed come here. The caller has checked the Host Permission.
 */
/**
 * Internal options: `authorized` when the caller has already authorised the write (including
 * seeding); `term: false` skips the term for background demo Deliveries.
 */
export interface DeliveryWriteOptions {
  readonly ids?: { delivery?: Id; custodies?: readonly Id[]; term?: Id; request?: Id };
  readonly carriedFrom?: ReadonlyMap<number, Id>;
  readonly authorized?: boolean;
  readonly term?: boolean;
}

export async function writeDelivery(ctx: CommandContext, input: RecordDeliveryInput & DeliveryWriteOptions): Promise<DeliveryResult> {
  if (input.lines.length === 0) throw refuse('invalid_input', 'delivery_lines_required', ['lines']);
  const today = assetsToday(ctx);
  const holder: Holder = await resolveHolder(ctx, input.holder, today);
  if (!input.authorized) await authorizeHolder(ctx, ASSETS_MANAGE, holder);
  if (input.reason === 'recatalogued' && !input.deliveredAt) throw refuse('invalid_input', 'original_delivery_required', ['deliveredAt']);
  const deliveredAt = input.deliveredAt ?? ctx.clock.now();
  if (Instant.isAfter(deliveredAt, ctx.clock.now())) throw refuse('invalid_input', 'delivered_in_future', ['deliveredAt']);

  const prepared: PreparedLine[] = [];
  const seenAssets = new Set<Id>();
  for (const [index, line] of input.lines.entries()) {
    const path = ['lines', String(index)];
    if (!(CONDITIONS as readonly string[]).includes(line.conditionOut)) throw refuse('invalid_input', 'condition_invalid', [...path, 'conditionOut']);
    const provision = line.provisionId ? await findProvision(ctx, line.provisionId) : null;
    if (provision && (holder.relationshipId === null || provision.relationshipId !== holder.relationshipId)) throw refuse('invalid_input', 'provision_of_another_holder', [...path, 'provisionId']);
    const assetId = line.assetId ?? provision?.assetId ?? null;
    if (assetId) {
      if (seenAssets.has(assetId)) throw refuse('invalid_input', 'asset_repeated', [...path, 'assetId']);
      seenAssets.add(assetId);
      const assetRow = await findAsset(ctx, assetId, { lock: true });
      if (!canDeliver(assetRow.state, provision !== null && assetRow.reservedForProvisionId === provision.id)) throw refuse('domain_rule_violated', 'asset_not_available', [...path, 'assetId']);
      if (provision && provision.assetTypeId !== assetRow.assetTypeId) throw refuse('invalid_input', 'asset_wrong_type', [...path, 'assetId']);
      const type = await findAssetType(ctx, assetRow.assetTypeId);
      prepared.push({
        input: line,
        assetTypeId: type.id,
        assetId,
        quantity: 1,
        termRequired: type.termRequired,
        item: { type: type.name, tag: assetRow.tag, serialNumber: assetRow.serialNumber, model: assetRow.model, quantity: 1, accessories: text(line.accessories), condition: line.conditionOut },
      });
      continue;
    }
    const typeId = line.assetTypeId ?? provision?.assetTypeId ?? null;
    if (!typeId) throw refuse('invalid_input', 'asset_or_type_required', [...path, 'assetId']);
    const type = await findAssetType(ctx, typeId);
    if (type.tracking === 'individual') throw refuse('invalid_input', 'asset_required_for_type', [...path, 'assetId']);
    const quantity = line.quantity ?? provision?.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1) throw refuse('invalid_input', 'quantity_invalid', [...path, 'quantity']);
    prepared.push({
      input: line,
      assetTypeId: type.id,
      assetId: null,
      quantity,
      termRequired: type.termRequired,
      item: { type: type.name, tag: null, serialNumber: null, model: null, quantity, accessories: text(line.accessories), condition: line.conditionOut },
    });
  }

  const [delivery] = await ctx.tx.insert(assetsDelivery).values({
    organizationId: ctx.organization.id,
    ...(input.ids?.delivery ? { id: input.ids.delivery } : {}),
    ...holder,
    deliveredAt,
    place: text(input.place),
    state: 'delivered',
    deliveredBy: actorId(ctx),
  }).returning();
  const custodyIds: Id[] = [];
  const assetsByProvision = new Map<Id, Id | null>();
  for (const [index, line] of prepared.entries()) {
    const id = input.ids?.custodies?.[index];
    const [custody] = await ctx.tx.insert(assetsCustody).values({
      organizationId: ctx.organization.id,
      ...(id ? { id } : {}),
      deliveryId: delivery!.id,
      ...holder,
      assetId: line.assetId,
      assetTypeId: line.assetTypeId,
      quantity: line.quantity,
      conditionOut: line.input.conditionOut,
      accessories: text(line.input.accessories),
      evidenceDocumentIds: [...new Set(line.input.evidenceDocumentIds ?? [])],
      expectedReturn: line.input.expectedReturn ?? null,
      state: 'open',
      carriedFromCustodyId: input.carriedFrom?.get(index) ?? null,
    }).returning();
    custodyIds.push(custody!.id);
    if (line.assetId) {
      const assetRow = await findAsset(ctx, line.assetId, { lock: true });
      await setAssetState(ctx, assetRow, 'in_custody');
      await recordAuditEvent(ctx, { action: 'assets.asset.delivered', subject: { kind: assetKind, id: assetRow.id, legalEntityId: assetRow.legalEntityId } });
    }
    if (line.input.provisionId) assetsByProvision.set(line.input.provisionId, line.assetId);
    await recordAuditEvent(ctx, {
      action: 'assets.custody.opened',
      subject: custodySubject(custody!),
      changes: [{ table: assetsCustody, id: custody!.id, fields: [{ column: assetsCustody.conditionOut, to: line.input.conditionOut }, assetsCustody.expectedReturn] }],
    });
  }
  await markDelivered(ctx, [...assetsByProvision.keys()], delivery!.id, assetsByProvision);

  let termDocumentId: Id | null = null;
  let termRequestId: Id | null = null;
  if (input.term !== false && holder.personId !== null && holder.relationshipId !== null && (input.acknowledgeReceipt || prepared.some(line => line.termRequired))) {
    const term = await issueTerm(ctx, { holder: { ...holder, personId: holder.personId, relationshipId: holder.relationshipId }, deliveryId: delivery!.id, place: text(input.place), deliveredAt, items: prepared.map(line => line.item), ids: input.ids, authorized: input.authorized === true });
    termDocumentId = term.documentId;
    termRequestId = term.requestId;
    await ctx.tx.update(assetsDelivery).set({ termDocumentId, termRequestId, version: delivery!.version + 1 })
      .where(and(eq(assetsDelivery.organizationId, ctx.organization.id), eq(assetsDelivery.id, delivery!.id)));
  }
  await recordAuditEvent(ctx, {
    action: input.reason === 'recatalogued' ? 'assets.delivery.recatalogued' : 'assets.delivery.recorded',
    subject: deliverySubject(delivery!),
    changes: [{ table: assetsDelivery, id: delivery!.id, fields: [assetsDelivery.deliveredAt, assetsDelivery.place, { column: assetsDelivery.termDocumentId, to: termDocumentId }] }],
  });
  await publish(ctx, deliveryRecorded, {
    subject: { kind: deliveryKind, id: delivery!.id },
    legalEntityId: holder.legalEntityId,
    data: { deliveryId: delivery!.id, holderKind: holder.holderKind, relationshipId: holder.relationshipId, workLocationId: holder.workLocationId, custodyIds, termRequestId },
  });
  return { deliveryId: delivery!.id, custodyIds, termDocumentId, termRequestId };
}

/** Generates and issues the term of one Delivery and asks the holder to accept it. */
async function issueTerm(ctx: CommandContext, input: {
  holder: Holder & { personId: Id; relationshipId: Id };
  deliveryId: Id;
  place: string | null;
  deliveredAt: Instant;
  items: readonly DocumentItem[];
  ids?: { term?: Id; request?: Id };
  authorized: boolean;
}): Promise<{ documentId: Id; requestId: Id }> {
  const entity = await legalEntityFacts(ctx, input.holder.legalEntityId);
  const date = assetsToday(ctx);
  const anchors = await relationshipAnchors(ctx, input.holder.relationshipId, date);
  const names = await people(ctx).displayNames(ctx, { personIds: [input.holder.personId], purpose: 'legal' });
  const placement = await placementFacts(ctx, input.holder.relationshipId, date);
  const language = languageFor(entity.country);
  const html = renderTerm({
    language,
    holderName: names.get(input.holder.personId) ?? '',
    registrationNumber: anchors.registrationNumber,
    legalEntityName: entity.name,
    date,
    place: input.place,
    arrangement: placement.setting === 'unknown' ? null : placement.setting.arrangement,
    items: input.items,
  });
  const file: DocumentFile = { name: `responsibility-term-${date}.html`, bytes: new TextEncoder().encode(html), generated: 'text/html' };
  const store = input.authorized ? storeDocumentFor : storeDocument;
  const ask = input.authorized ? requestAcceptanceFor : requestAcceptance;
  const document = await store(ctx, {
    type: DOCUMENT_TYPES.term,
    relationshipId: input.holder.relationshipId,
    legalEntityId: input.holder.legalEntityId,
    subject: { kind: deliveryKind, id: input.deliveryId },
    dataClass: 'employment',
    retentionRule: CUSTODY_RETENTION,
    file,
    ...(input.ids?.term ? { id: input.ids.term } : {}),
  });
  const request = await ask(ctx, {
    documentId: document.id,
    personId: input.holder.personId,
    relationshipId: input.holder.relationshipId,
    subject: { kind: deliveryKind, id: input.deliveryId },
    ...(input.ids?.request ? { id: input.ids.request } : {}),
  });
  return { documentId: document.id, requestId: request.id };
}

export const recordDelivery = defineCommand('assets.recordDelivery', async (ctx, input: RecordDeliveryInput): Promise<DeliveryResult> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  return writeDelivery(ctx, input);
});

/** The Delivery row, or `not_found`. */
export async function findDelivery(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<DeliveryRow> {
  const query = ctx.tx.select().from(assetsDelivery).where(and(eq(assetsDelivery.organizationId, ctx.organization.id), eq(assetsDelivery.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('delivery');
  return row;
}

/** Records the signed printout against the original request after the owner authorized the recorder. */
export async function writeSignedTerm(ctx: CommandContext, row: DeliveryRow, input: { file: DocumentFile; signedOn?: LocalDate }): Promise<{ id: Id; version: number }> {
  if (row.relationshipId === null || row.termRequestId === null) throw refuse('domain_rule_violated', 'term_not_applicable');
  const document = await storeDocumentFor(ctx, {
    type: DOCUMENT_TYPES.term,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    subject: { kind: deliveryKind, id: row.id },
    dataClass: 'employment',
    retentionRule: CUSTODY_RETENTION,
    file: input.file,
  });
  await recordOnBehalfFor(ctx, {
    acceptanceIds: [row.termRequestId], outcome: 'signed', signedDocument: { documentId: document.id },
    ...(input.signedOn ? { signedOn: input.signedOn } : {}),
  });
  const [updated] = await ctx.tx.update(assetsDelivery).set({ signedTermDocumentId: document.id, version: row.version + 1 })
    .where(and(eq(assetsDelivery.organizationId, ctx.organization.id), eq(assetsDelivery.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.delivery.signed_term_stored',
    subject: deliverySubject(row),
    changes: [{ table: assetsDelivery, id: row.id, fields: [{ column: assetsDelivery.signedTermDocumentId, to: document.id }] }],
  });
  return { id: updated!.id, version: updated!.version };
}

export const storeSignedTerm = defineCommand('assets.storeSignedTerm', async (ctx, input: { deliveryId: Id; file: DocumentFile; signedOn?: LocalDate }) => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await findDelivery(ctx, input.deliveryId, { lock: true });
  await authorizeHolder(ctx, ASSETS_MANAGE, row);
  ctx.expectVersion(row.version);
  return writeSignedTerm(ctx, row, input);
});

/** Whether the original request has evidence (in-app or paper), or no term was needed. */
export async function termSettled(ctx: OperationContext, row: Pick<DeliveryRow, 'termRequestId'>): Promise<'settled' | 'pending'> {
  if (row.termRequestId === null) return 'settled';
  const status = await acceptanceStatus(ctx, { requestId: row.termRequestId });
  return status.acceptanceId !== null ? 'settled' : 'pending';
}

/** The Custodian may print the issued term without a Grant to read other employment Documents. */
export async function authorizeDeliveryDocument(ctx: OperationContext, input: { subjectId: Id; documentId: Id }): Promise<'allowed' | 'denied'> {
  const readers = [ASSETS_VIEW, 'huvela.documents.view', 'huvela.self.use'] as const;
  for (const capability of readers) {
    if (!ctx.can(capability)) continue;
    const rows = await readAboutHolders<{ id: Id; termDocumentId: Id | null; signedTermDocumentId: Id | null }>(ctx, {
      capability,
      subjectKind: deliveryKind,
      tables: assetsDelivery,
      anchors: assetsDelivery,
      ...(capability === 'huvela.self.use' ? { selfOnly: true } : {}),
      query: ({ where, select }) => ctx.tx.select({
        id: assetsDelivery.id, termDocumentId: assetsDelivery.termDocumentId, signedTermDocumentId: assetsDelivery.signedTermDocumentId, ...select,
      }).from(assetsDelivery).where(and(eq(assetsDelivery.organizationId, ctx.organization.id), eq(assetsDelivery.id, input.subjectId), where)),
    });
    if (rows.some(row => row.termDocumentId === input.documentId || row.signedTermDocumentId === input.documentId)) return 'allowed';
  }
  return 'denied';
}

/** The Custody row, or `not_found`; with `lock`, locked until the command commits. */
export async function findCustody(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CustodyRow> {
  const query = ctx.tx.select().from(assetsCustody).where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('custody');
  return row;
}

/** The open Custodies of a relationship. */
export async function openCustodiesOf(ctx: OperationContext, relationshipId: Id): Promise<CustodyRow[]> {
  return ctx.tx.select().from(assetsCustody)
    .where(and(eq(assetsCustody.organizationId, ctx.organization.id), eq(assetsCustody.relationshipId, relationshipId), eq(assetsCustody.state, 'open')));
}

/** The Deliveries of some Custodies, keyed by Delivery id. */
export async function deliveriesOf(ctx: OperationContext, deliveryIds: readonly Id[]): Promise<Map<Id, DeliveryRow>> {
  if (deliveryIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(assetsDelivery)
    .where(and(eq(assetsDelivery.organizationId, ctx.organization.id), inArray(assetsDelivery.id, [...new Set(deliveryIds)])));
  return new Map(rows.map(row => [row.id, row]));
}
