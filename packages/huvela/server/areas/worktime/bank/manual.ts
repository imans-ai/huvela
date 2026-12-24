/**
 * Manual hour-bank entries: a holder of `huvela.hour_bank.adjust` asks, with a reason and a
 * Document; a second holder decides (the requester is never eligible; the recorded sole-authority
 * outcome is allowed). Corrections are `reversal` entries, never deletions. An opening balance
 * comes in as a lot with its own `earned_on` and `expires_on`; a balance whose vintages are unknown
 * is one lot marked `needs_review`.
 *
 * - `postManualEntry(ctx, { relationshipId, kind, seconds?, earnedOn?, expiresOn?, reversesEntryId?, vintagesUnknown?, reason, documentId? })`.
 * - Request Type `worktime.hour_bank_manual`: `onResolved` posts the entry in the deciding
 *   transaction.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { documentFacts } from '../../../kernel/documents';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { LocalDate, TimeZone, today as todayIn } from '../../../kernel/time';
import { TIME_ADMINISTRATOR } from '../treatment/defaults';
import { BANK_PAGE, hourBankEntryKind, manualEntryKind } from './kinds';
import { manualEntryDecidedType } from './notices';
import { type ManualKind, worktimeHourBankManualRequest } from './schema';
import { actorId, authorizeTime, cleanText, refusal, relationshipSubject } from './shared';
import { LedgerWriter } from './store';
import { scheduleExpiryWarnings } from './work';

export const MANUAL_ENTRY_TYPE = 'worktime.hour_bank_manual';

type ManualRow = typeof worktimeHourBankManualRequest.$inferSelect;

export interface ManualEntryView {
  readonly approvalCaseId: Id | null;
  readonly id: Id;
  readonly relationshipId: Id;
  readonly kind: ManualKind;
  readonly seconds: number;
  readonly earnedOn: LocalDate | null;
  readonly expiresOn: LocalDate | null;
  readonly reason: string;
  readonly state: ManualRow['state'];
  readonly entryId: Id | null;
  readonly version: number;
}

const view = (row: ManualRow): ManualEntryView => ({
  approvalCaseId: row.approvalCaseId,
  id: row.id,
  relationshipId: row.relationshipId,
  kind: row.kind,
  seconds: row.seconds,
  earnedOn: row.earnedOn,
  expiresOn: row.expiresOn,
  reason: row.reason,
  state: row.state,
  entryId: row.entryId,
  version: row.version,
});

/** Posts an approved manual entry to the ledger. */
async function apply(ctx: CommandContext, row: ManualRow): Promise<Id> {
  const writer = await LedgerWriter.open(ctx, { relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId });
  const today = row.earnedOn ?? todayIn(ctx.clock, TimeZone.utc);
  let entryId: Id;
  if (row.kind === 'reversal') {
    if (!row.reversesEntryId || writer.isReversed(row.reversesEntryId)) throw refusal('bank', 'domain_rule_violated', 'already_reversed');
    entryId = (await writer.reverse(row.reversesEntryId, { postedOn: today, sheetId: null, manualRequestId: row.id, note: row.reason })).id;
  }
  else if (row.kind === 'debit') {
    entryId = (await writer.debit({ kind: 'manual_entry', seconds: row.seconds, postedOn: today, sheetId: null, manualRequestId: row.id, note: row.reason })).entry.id;
  }
  else {
    const entry = await writer.credit({
      kind: row.kind === 'opening_balance' ? 'opening_balance' : 'manual_entry',
      earnedOn: row.earnedOn!,
      expiresOn: row.expiresOn!,
      workedSeconds: row.seconds,
      creditedSeconds: row.seconds,
      planVersionId: null,
      overtimeKind: null,
      premiumRate: null,
      premiumProvenance: null,
      source: row.kind === 'opening_balance' ? 'opening_balance' : 'manual_entry',
      sourceId: row.id,
      sourceResultId: null,
      documentId: row.documentId,
      needsReview: row.vintagesUnknown,
      sheetId: null,
      manualRequestId: row.id,
      note: row.reason,
      postedOn: row.earnedOn!,
    });
    entryId = entry.id;
    const lot = writer.ledger.lots.find(item => item.id === entry.lotId);
    if (lot) await scheduleExpiryWarnings(ctx, lot, [30, 7]);
  }
  await writer.announce(null);
  return entryId;
}

async function onResolved(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const [row] = await ctx.tx.select().from(worktimeHourBankManualRequest)
    .where(and(eq(worktimeHourBankManualRequest.organizationId, ctx.organization.id), eq(worktimeHourBankManualRequest.id, resolution.subject.id)))
    .for('update');
  if (!row || row.state !== 'requested') return;
  const now = ctx.clock.now();
  if (resolution.state === 'approved') {
    const entryId = await apply(ctx, row);
    await ctx.tx.update(worktimeHourBankManualRequest).set({ state: 'applied', entryId, decidedAt: now, version: row.version + 1 }).where(eq(worktimeHourBankManualRequest.id, row.id));
    await recordAuditEvent(ctx, {
      action: 'worktime.hour_bank.manual_applied',
      subject: { kind: hourBankEntryKind, id: entryId, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      reason: row.reason,
    });
  }
  else {
    const state = resolution.state === 'rejected' ? 'rejected' : 'withdrawn';
    await ctx.tx.update(worktimeHourBankManualRequest).set({ state, decidedAt: now, version: row.version + 1 }).where(eq(worktimeHourBankManualRequest.id, row.id));
    await recordAuditEvent(ctx, {
      action: `worktime.hour_bank.manual_${state}`,
      subject: { kind: manualEntryKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      changes: [{ table: worktimeHourBankManualRequest, id: row.id, fields: [{ column: worktimeHourBankManualRequest.state, from: row.state, to: state }] }],
    });
  }
  if (resolution.state === 'approved' || resolution.state === 'rejected') {
    await emit(ctx, {
      type: manualEntryDecidedType,
      recipients: row.requesterPersonId ? [{ personId: row.requesterPersonId }] : [{ userId: row.requestedBy }],
      subject: { kind: manualEntryKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
      params: { outcome: resolution.state },
      key: `worktime.manual_entry_decided:${row.id}`,
    });
  }
}

export const manualEntryType = defineRequestType({
  key: MANUAL_ENTRY_TYPE,
  labelKey: 'huvela.worktime.bank.request_types.manual_entry',
  subjectKind: manualEntryKind,
  facts: { kind: 'code', legal_entity: 'legal_entity' },
  defaultRoute: {
    stages: [{
      key: 'second_holder',
      label: 'huvela.worktime.bank.stages.second_holder',
      approvers: [{ kind: 'profile_holders', profile: TIME_ADMINISTRATOR, dataClass: 'time' }],
      quorum: { kind: 'any' },
    }],
    fallback: { kind: 'profile_holders', profile: TIME_ADMINISTRATOR, dataClass: 'time' },
  },
  soleAuthority: true,
  link: subject => `${BANK_PAGE}?manual=${subject.id}`,
  onResolved,
});

export interface ManualEntryInput {
  readonly relationshipId: Id;
  readonly kind: ManualKind;
  readonly seconds?: number;
  readonly earnedOn?: LocalDate | null;
  readonly expiresOn?: LocalDate | null;
  readonly reversesEntryId?: Id | null;
  readonly vintagesUnknown?: boolean;
  readonly reason: string;
  readonly documentId?: Id | null;
  readonly id?: Id;
}

export const postManualEntry = defineCommand('worktime.postManualEntry', async (ctx, input: ManualEntryInput): Promise<ManualEntryView> => {
  const subject = await relationshipSubject(ctx, input.relationshipId);
  await authorizeTime(ctx, subject, 'huvela.hour_bank.adjust');
  const reason = cleanText('bank', input.reason, 'reason');
  if (reason === null) throw refusal('bank', 'invalid_input', 'reason_required', 'reason');
  const earnedOn = input.earnedOn ? LocalDate.parse(input.earnedOn) : null;
  const expiresOn = input.expiresOn ? LocalDate.parse(input.expiresOn) : null;
  let seconds = input.seconds ?? 0;
  if (input.kind === 'reversal') {
    if (!input.reversesEntryId) throw refusal('bank', 'invalid_input', 'entry_required', 'reversesEntryId');
  }
  else if (!Number.isInteger(seconds) || seconds <= 0 || seconds > 2000 * 3600) {
    throw refusal('bank', 'invalid_input', 'seconds_out_of_range', 'seconds');
  }
  if (input.kind === 'credit' || input.kind === 'opening_balance') {
    if (!earnedOn) throw refusal('bank', 'invalid_input', 'earned_on_required', 'earnedOn');
    if (!expiresOn || expiresOn < earnedOn) throw refusal('bank', 'invalid_input', 'expires_on_invalid', 'expiresOn');
  }
  if (!input.documentId) throw refusal('bank', 'invalid_input', 'document_required', 'documentId');
  const evidence = (await documentFacts(ctx, { personIds: [subject.personId] })).find(document => document.id === input.documentId);
  if (!evidence || evidence.relationshipId !== subject.relationshipId || evidence.state !== 'issued') throw refusal('bank', 'invalid_input', 'document_invalid', 'documentId');
  if (input.kind === 'reversal') seconds = 0;
  const [row] = await ctx.tx.insert(worktimeHourBankManualRequest).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    personId: subject.personId,
    relationshipId: subject.relationshipId,
    legalEntityId: subject.legalEntityId,
    kind: input.kind,
    seconds,
    earnedOn,
    expiresOn,
    reversesEntryId: input.reversesEntryId ?? null,
    vintagesUnknown: input.vintagesUnknown ?? false,
    reason,
    documentId: input.documentId ?? null,
    state: 'requested',
    requestedBy: actorId(ctx),
    requesterPersonId: await linkedPersonOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'worktime.hour_bank.manual_requested',
    subject: { kind: manualEntryKind, id: row!.id, personId: subject.personId, employmentRelationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    reason,
    changes: [{ table: worktimeHourBankManualRequest, id: row!.id, fields: [{ column: worktimeHourBankManualRequest.kind, to: input.kind }, worktimeHourBankManualRequest.seconds] }],
  });
  const opened = await openCase(ctx, {
    requestType: MANUAL_ENTRY_TYPE,
    subject: { kind: manualEntryKind, id: row!.id, personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
    revision: String(row!.version),
    facts: { kind: input.kind, legal_entity: subject.legalEntityId },
    requesterPersonId: row!.requesterPersonId,
  });
  if (opened.status === 'not_coverable') throw refusal('bank', 'domain_rule_violated', 'route_not_coverable');
  const [updated] = await ctx.tx.update(worktimeHourBankManualRequest).set({ approvalCaseId: opened.caseId }).where(eq(worktimeHourBankManualRequest.id, row!.id)).returning();
  // The case may have closed at once under the recorded sole-authority outcome; read the row again.
  const [after] = await ctx.tx.select().from(worktimeHourBankManualRequest).where(eq(worktimeHourBankManualRequest.id, row!.id));
  return view(after ?? updated!);
});
