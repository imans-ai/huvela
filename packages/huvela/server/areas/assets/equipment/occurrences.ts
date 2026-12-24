/**
 * Asset Occurrences and Charge Referrals (ADR 0083). An occurrence is what happened to an item
 * under Custody: loss, theft, damage, malfunction, or not returned after the grace period. Loss and
 * theft set the Asset `missing`; resolving it records an outcome (repair, replace, write off,
 * recovered, no action) and moves the Asset accordingly. Evidence (photographs, a police report) is
 * readable by the Custodian and HR only.
 *
 * A Charge Referral is never a deduction: a person holding `huvela.assets.charge_refer` records the
 * reason, the worker's own account and evidence, and payroll receives `assets.charge.referred.v1`
 * and decides. One referral per occurrence; nothing here computes or applies an amount.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { publish } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';
import { OCCURRENCE_KINDS, OCCURRENCE_OUTCOMES, type OccurrenceKind, type OccurrenceOutcome, pastGrace, stateOnReport, stateOnResolve } from './domain/model';
import { noPermission, notFound, refuse } from './errors';
import { chargeReferred, occurrenceOpened } from './events';
import { authorizeHolder } from './holders';
import { findAsset, findAssetType, setAssetState } from './inventory';
import { findCustody } from './deliveries';
import { ASSETS_CHARGE_REFER, ASSETS_MANAGE, ASSETS_REQUEST, assetKind, assetsToday, chargeReferralKind, occurrenceKind } from './kinds';
import { custodiansOf, queueItemType } from './notices';
import { openProvisions } from './provisions';
import { findReturnDue, writeReturn } from './returns';
import { assetsChargeReferral, assetsOccurrence } from './schema';
import { settingsOf } from './settings';
import { actorId, noticeSubject, text } from './shared';

export type OccurrenceRow = typeof assetsOccurrence.$inferSelect;

export const occurrenceSubject = (row: Pick<OccurrenceRow, 'id' | 'personId' | 'relationshipId' | 'legalEntityId'>) => ({
  kind: occurrenceKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

export interface ReportOccurrenceInput {
  readonly custodyId: Id;
  readonly kind: OccurrenceKind;
  readonly occurredOn: LocalDate;
  readonly description: string;
  readonly evidenceDocumentIds?: readonly Id[];
}

export async function findOccurrence(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<OccurrenceRow> {
  const query = ctx.tx.select().from(assetsOccurrence).where(and(eq(assetsOccurrence.organizationId, ctx.organization.id), eq(assetsOccurrence.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('asset_occurrence');
  return row;
}

/** Writes an occurrence, moves its Asset and tells the Custodians; the command, the due work and the demo seed come here. */
export async function writeOccurrence(ctx: CommandContext, input: ReportOccurrenceInput & { readonly newId?: Id }): Promise<OccurrenceRow> {
  if (!(OCCURRENCE_KINDS as readonly string[]).includes(input.kind)) throw refuse('invalid_input', 'occurrence_kind_invalid', ['kind']);
  const description = text(input.description);
  if (description === null) throw refuse('invalid_input', 'description_required', ['description']);
  if (input.occurredOn > assetsToday(ctx)) throw refuse('invalid_input', 'occurred_in_future', ['occurredOn']);
  const custody = await findCustody(ctx, input.custodyId);
  if (custody.state !== 'open' && input.kind !== 'damage') throw refuse('domain_rule_violated', 'custody_closed');
  const [row] = await ctx.tx.insert(assetsOccurrence).values({
    organizationId: ctx.organization.id,
    ...(input.newId ? { id: input.newId } : {}),
    custodyId: custody.id,
    assetId: custody.assetId,
    relationshipId: custody.relationshipId,
    personId: custody.personId,
    legalEntityId: custody.legalEntityId,
    kind: input.kind,
    occurredOn: input.occurredOn,
    reportedAt: ctx.clock.now(),
    description,
    evidenceDocumentIds: [...new Set(input.evidenceDocumentIds ?? [])],
    reportedBy: actorId(ctx),
  }).returning();
  const next = stateOnReport(input.kind);
  if (next !== null && custody.assetId !== null) {
    const assetRow = await findAsset(ctx, custody.assetId, { lock: true });
    await setAssetState(ctx, assetRow, next);
    await recordAuditEvent(ctx, {
      action: 'assets.asset.reported_missing',
      subject: { kind: assetKind, id: assetRow.id, legalEntityId: assetRow.legalEntityId },
    });
  }
  await recordAuditEvent(ctx, {
    action: 'assets.occurrence.opened',
    subject: occurrenceSubject(row!),
    changes: [{ table: assetsOccurrence, id: row!.id, fields: [{ column: assetsOccurrence.kind, to: input.kind }, assetsOccurrence.occurredOn, assetsOccurrence.description] }],
  });
  await publish(ctx, occurrenceOpened, {
    subject: { kind: occurrenceKind, id: row!.id },
    legalEntityId: custody.legalEntityId,
    data: { occurrenceId: row!.id, custodyId: custody.id, relationshipId: custody.relationshipId, kind: input.kind },
  });
  const type = await findAssetType(ctx, custody.assetTypeId);
  const recipients = await custodiansOf(ctx, { legalEntityId: custody.legalEntityId, relationshipId: custody.relationshipId, namedPersonId: type.custodianPersonId });
  if (recipients.length > 0) {
    await emit(ctx, { type: queueItemType, recipients, subject: noticeSubject(occurrenceSubject(row!)), params: { section: 'occurrences' }, key: `assets.occurrence:${row!.id}` });
  }
  return row!;
}

/**
 * Reports an occurrence: the holder about their own item (`huvela.assets.request`), or a Custodian
 * (`huvela.assets.manage`).
 */
export const reportOccurrence = defineCommand('assets.reportOccurrence', async (ctx, input: ReportOccurrenceInput): Promise<{ id: Id; version: number }> => {
  if (input.kind === 'not_received') throw refuse('invalid_input', 'occurrence_kind_invalid', ['kind']);
  const custody = await findCustody(ctx, input.custodyId);
  const self = custody.personId !== null && (await linkedPersonOf(ctx)) === custody.personId;
  const capability = self ? ASSETS_REQUEST : ASSETS_MANAGE;
  if (!ctx.can(capability)) throw noPermission(capability);
  await authorizeHolder(ctx, capability, custody);
  const row = await writeOccurrence(ctx, input);
  return { id: row.id, version: row.version };
});

export interface ResolveOccurrenceInput {
  readonly occurrenceId: Id;
  readonly outcome: OccurrenceOutcome;
  readonly note?: string | null;
}

/** Writes the outcome and its consequences on the Asset and the Custody; the command and the demo seed come here. */
export async function writeResolution(ctx: CommandContext, input: ResolveOccurrenceInput & { readonly authorized?: boolean }): Promise<OccurrenceRow> {
  if (!(OCCURRENCE_OUTCOMES as readonly string[]).includes(input.outcome)) throw refuse('invalid_input', 'outcome_invalid', ['outcome']);
  const row = await findOccurrence(ctx, input.occurrenceId, { lock: true });
  if (row.outcome !== null) throw refuse('domain_rule_violated', 'occurrence_resolved');
  const custody = await findCustody(ctx, row.custodyId);
  if (!input.authorized) await authorizeHolder(ctx, ASSETS_MANAGE, custody);
  const lost = row.kind === 'loss' || row.kind === 'theft' || row.kind === 'not_returned' || row.kind === 'not_received';
  if (custody.state === 'open' && lost && (input.outcome === 'write_off' || input.outcome === 'replace')) {
    await writeReturn(ctx, { custodyId: custody.id, condition: null, reason: input.outcome === 'replace' ? 'replaced' : 'written_off', receipt: false, authorized: true });
  }
  if (input.outcome === 'replace' && custody.relationshipId !== null) {
    await openProvisions(ctx, { relationshipId: custody.relationshipId, origin: 'manual', lines: [{ assetTypeId: custody.assetTypeId, quantity: custody.quantity }] });
  }
  const after = await findCustody(ctx, custody.id);
  const next = stateOnResolve(input.outcome, after.state === 'open');
  if (next !== null && row.assetId !== null) {
    const assetRow = await findAsset(ctx, row.assetId, { lock: true });
    if (assetRow.state !== next) {
      await setAssetState(ctx, assetRow, next, next === 'retired' ? { retiredAt: ctx.clock.now() } : {});
      await recordAuditEvent(ctx, { action: `assets.asset.${next}`, subject: { kind: assetKind, id: assetRow.id, legalEntityId: assetRow.legalEntityId } });
    }
  }
  const [updated] = await ctx.tx.update(assetsOccurrence).set({
    outcome: input.outcome,
    resolvedAt: ctx.clock.now(),
    resolvedBy: actorId(ctx),
    resolutionNote: text(input.note),
    version: row.version + 1,
  }).where(and(eq(assetsOccurrence.organizationId, ctx.organization.id), eq(assetsOccurrence.id, row.id))).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.occurrence.resolved',
    subject: occurrenceSubject(row),
    changes: [{ table: assetsOccurrence, id: row.id, fields: [{ column: assetsOccurrence.outcome, to: input.outcome }, assetsOccurrence.resolutionNote] }],
  });
  return updated!;
}

export const resolveOccurrence = defineCommand('assets.resolveOccurrence', async (ctx, input: ResolveOccurrenceInput): Promise<{ id: Id; version: number }> => {
  if (!ctx.can(ASSETS_MANAGE)) throw noPermission(ASSETS_MANAGE);
  const row = await findOccurrence(ctx, input.occurrenceId);
  ctx.expectVersion(row.version);
  const updated = await writeResolution(ctx, input);
  return { id: updated.id, version: updated.version };
});

export interface ReferChargeInput {
  readonly occurrenceId: Id;
  readonly reason: string;
  readonly workerAccount?: string | null;
  readonly evidenceDocumentIds?: readonly Id[];
}

/** Refers a possible charge about an occurrence to payroll (ADR 0083): a record and an event, never an amount. */
export const referCharge = defineCommand('assets.referCharge', async (ctx, input: ReferChargeInput): Promise<{ id: Id }> => {
  if (!ctx.can(ASSETS_CHARGE_REFER)) throw noPermission(ASSETS_CHARGE_REFER);
  const reason = text(input.reason);
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  const occurrence = await findOccurrence(ctx, input.occurrenceId);
  if (occurrence.kind === 'not_received') throw refuse('domain_rule_violated', 'disputed_receipt_no_charge');
  if (occurrence.relationshipId === null || occurrence.personId === null) throw refuse('domain_rule_violated', 'charge_needs_relationship');
  await authorizeHolder(ctx, ASSETS_CHARGE_REFER, occurrence);
  const [taken] = await ctx.tx.select({ id: assetsChargeReferral.id }).from(assetsChargeReferral)
    .where(and(eq(assetsChargeReferral.organizationId, ctx.organization.id), eq(assetsChargeReferral.occurrenceId, occurrence.id)));
  if (taken) throw refuse('domain_rule_violated', 'charge_already_referred');
  const [row] = await ctx.tx.insert(assetsChargeReferral).values({
    organizationId: ctx.organization.id,
    occurrenceId: occurrence.id,
    relationshipId: occurrence.relationshipId,
    legalEntityId: occurrence.legalEntityId,
    reason,
    workerAccount: text(input.workerAccount),
    evidenceDocumentIds: [...new Set(input.evidenceDocumentIds ?? [])],
    referredAt: ctx.clock.now(),
    referredBy: actorId(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'assets.charge.referred',
    subject: { kind: chargeReferralKind, id: row!.id, personId: occurrence.personId, employmentRelationshipId: occurrence.relationshipId, legalEntityId: occurrence.legalEntityId },
    changes: [{ table: assetsChargeReferral, id: row!.id, fields: [assetsChargeReferral.reason, assetsChargeReferral.workerAccount] }],
  });
  await publish(ctx, chargeReferred, {
    subject: { kind: chargeReferralKind, id: row!.id },
    legalEntityId: occurrence.legalEntityId,
    data: { referralId: row!.id, occurrenceId: occurrence.id, relationshipId: occurrence.relationshipId, legalEntityId: occurrence.legalEntityId },
  });
  return { id: row!.id };
});

/**
 * The due work after a return-due line's grace period: if the item is still neither received nor
 * dispatched, open one `not_returned` occurrence. It establishes no liability by itself.
 */
export async function onReturnGrace(ctx: CommandContext, returnDueId: Id): Promise<void> {
  const due = await findReturnDue(ctx, returnDueId).catch(() => null);
  if (!due || due.state !== 'open') return;
  const { graceDays } = await settingsOf(ctx);
  if (!pastGrace(due.dueOn, assetsToday(ctx), graceDays)) return;
  const [existing] = await ctx.tx.select({ id: assetsOccurrence.id }).from(assetsOccurrence)
    .where(and(eq(assetsOccurrence.organizationId, ctx.organization.id), eq(assetsOccurrence.custodyId, due.custodyId), eq(assetsOccurrence.kind, 'not_returned')));
  if (existing) return;
  await writeOccurrence(ctx, {
    custodyId: due.custodyId,
    kind: 'not_returned',
    occurredOn: assetsToday(ctx),
    description: 'not_returned_after_grace',
  });
}
