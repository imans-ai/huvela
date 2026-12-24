/**
 * Appending to the Recorder Journal, internal to the area: the only code that writes
 * `timeclock_journal`. Inside the caller's command it locks the Recorder row, takes the next number
 * of its gapless sequence (a counter on the row, never a database sequence or a `numbering` series,
 * so no number is ever skipped), hashes the record with the previous hash, inserts it, moves the
 * Recorder's head and high-water mark, and links the record into the Organization's evidence chain.
 * Two chains, one write.
 */
import { and, asc, desc, eq, gte } from 'drizzle-orm';
import { appendEvidence, recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { findRecorder, type RecorderRow } from '../recorders/recorders';
import { timeclockRecorder } from '../recorders/schema';
import { type CanonicalValue, type ChainCheck, JOURNAL_GENESIS, canonicalText, verifyLinks } from './domain/chain';
import { sha256Hex } from './hash';
import { type JournalKind, timeclockJournal } from './schema';

export type JournalRow = typeof timeclockJournal.$inferSelect;
type JournalInsert = typeof timeclockJournal.$inferInsert;

/** The payload columns of a record, as the caller gives them. */
export type JournalPayload = Omit<JournalInsert, 'id' | 'organizationId' | 'createdAt' | 'recorderId' | 'sequence' | 'kind' | 'recordedAt' | 'prevHash' | 'hash' | 'disposedAt'>;

/** The payload columns the hash covers, in a fixed list (a new column is added here and to the format tag). */
const CANONICAL_KEYS = [
  'punchedAt', 'timeZone', 'offsetSeconds', 'localDate', 'localTime', 'collector', 'transport', 'online', 'identification', 'deviceId',
  'idempotencyKey', 'declaredDirection', 'workerScheme', 'workerValue', 'personId', 'relationshipId', 'legalEntityId', 'annotations',
  'evidenceCommitment', 'punchPolicyVersionId', 'foreignSequence', 'sourceFileId', 'sourceLine', 'payload',
] as const;

function canonicalFields(payload: Partial<Record<(typeof CANONICAL_KEYS)[number], unknown>>): Record<string, CanonicalValue> {
  const fields: Record<string, CanonicalValue> = {};
  for (const key of CANONICAL_KEYS) {
    const value = payload[key];
    if (value === undefined || value === null) fields[key] = null;
    else if (key === 'payload') fields[key] = JSON.stringify(value, Object.keys(value as object).sort());
    else if (Array.isArray(value)) fields[key] = value.map(String);
    else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') fields[key] = value;
    else fields[key] = String(value);
  }
  return fields;
}

function hashOf(input: { organizationId: string; recorderId: Id; sequence: number; kind: string; recordedAt: Instant; payload: object }, previousHash: string): string {
  return sha256Hex(canonicalText({
    organizationId: input.organizationId,
    recorderId: input.recorderId,
    sequence: input.sequence,
    kind: input.kind,
    recordedAt: input.recordedAt,
    fields: canonicalFields(input.payload as Record<string, unknown>),
  }, previousHash));
}

/**
 * Appends one record to a Recorder's journal and the Organization's evidence chain, in the caller's
 * transaction. A `closed` Recorder records nothing; a `suspended` one refuses formal recording (its
 * caller falls back to a contingency Recorder).
 */
export async function sequenceState(ctx: CommandContext, recorderId: Id) {
  const [recorder] = await ctx.tx.select().from(timeclockRecorder)
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, recorderId)))
    .for('update');
  if (!recorder) throw new HuvelaError('not_found', { params: { subject: 'timeclock_recorder' }, message: 'timeclock: no such Recorder' });
  const [head] = await ctx.tx.select({ sequence: timeclockJournal.sequence, hash: timeclockJournal.hash }).from(timeclockJournal)
    .where(and(eq(timeclockJournal.organizationId, ctx.organization.id), eq(timeclockJournal.recorderId, recorderId)))
    .orderBy(desc(timeclockJournal.sequence)).limit(1);
  const known = Math.max(recorder.highWaterMark, recorder.lastSequence, head?.sequence ?? 0);
  return { recorder, head, known, gap: known > (head?.sequence ?? 0) };
}

export async function suspendSequence(ctx: CommandContext, recorder: RecorderRow): Promise<void> {
  if (recorder.state !== 'active') return;
  await ctx.tx.update(timeclockRecorder).set({ state: 'suspended', version: recorder.version + 1 })
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, recorder.id)));
  await recordAuditEvent(ctx, { action: 'timeclock.sequence.suspended', subject: { kind: 'timeclock_recorder', id: recorder.id } });
}

type AppendInput = { recorderId: Id; kind: JournalKind; recordedAt: Instant; payload: JournalPayload };

export async function appendRecord(ctx: CommandContext, input: AppendInput): Promise<JournalRow> {
  const { recorder, head, gap } = await sequenceState(ctx, input.recorderId);
  const deviceRevocation = input.kind === 'sensitive_event' && input.payload.payload?.event === 'device_revoked';
  if (gap || (!deviceRevocation && recorder.state !== 'active')) {
    const state = gap ? 'suspended' : recorder.state;
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: `huvela.timeclock.journal.errors.recorder_${state}`,
      message: `timeclock: the Recorder is ${state}`,
      details: { rule: `recorder_${state}` },
    });
  }
  return writeRecord(ctx, recorder, input, (head?.sequence ?? 0) + 1, head?.hash ?? JOURNAL_GENESIS);
}

export async function appendRecovery(ctx: CommandContext, input: { recorderId: Id; reason: string }) {
  const { recorder, head, known, gap } = await sequenceState(ctx, input.recorderId);
  ctx.expectVersion(recorder.version);
  if (!gap || recorder.state === 'closed') {
    throw new HuvelaError('domain_rule_violated', { details: { rule: 'no_recoverable_gap' } });
  }
  const from = (head?.sequence ?? 0) + 1;
  const row = await writeRecord(ctx, recorder, {
    recorderId: recorder.id,
    kind: 'sensitive_event',
    recordedAt: ctx.clock.now(),
    payload: { legalEntityId: recorder.legalEntityId, payload: { event: 'sequence_recovered', from, to: known, reason: input.reason } },
  }, known + 1, head?.hash ?? JOURNAL_GENESIS);
  await ctx.tx.update(timeclockRecorder).set({ state: 'active', version: recorder.version + 1 })
    .where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, recorder.id)));
  return { from, to: known, sequence: row.sequence, journalId: row.id };
}

async function writeRecord(ctx: CommandContext, recorder: RecorderRow, input: AppendInput, sequence: number, previous: string): Promise<JournalRow> {
  const hash = hashOf({ organizationId: ctx.organization.id, recorderId: recorder.id, sequence, kind: input.kind, recordedAt: input.recordedAt, payload: input.payload }, previous);
  const [row] = await ctx.tx.insert(timeclockJournal).values({
    ...input.payload,
    id: newId(),
    organizationId: ctx.organization.id,
    recorderId: recorder.id,
    sequence,
    kind: input.kind,
    recordedAt: input.recordedAt,
    prevHash: previous,
    hash,
  }).returning();
  await ctx.tx.update(timeclockRecorder).set({
    lastSequence: sequence,
    lastHash: hash,
    highWaterMark: Math.max(recorder.highWaterMark, sequence),
    lastRecordedAt: input.recordedAt,
  }).where(and(eq(timeclockRecorder.organizationId, ctx.organization.id), eq(timeclockRecorder.id, recorder.id)));
  await appendEvidence(ctx, { source: 'timeclock.journal', id: row!.id, contentHash: hash });
  return row!;
}

/**
 * Verifies a Recorder's own chain from a sequence number (default the first): no number missing,
 * every link intact, every payload still giving its hash. A tombstone is checked by its link only.
 * Host Permission `huvela.timeclock.manage` (the route's); reads no personal field.
 */
export const verifyJournal = defineQuery('timeclock.verifyJournal', async (ctx, input: { recorderId: Id; fromSequence?: number }): Promise<ChainCheck & { readonly recorderId: Id }> => {
  const recorder = await findRecorder(ctx, input.recorderId);
  const from = Math.max(1, input.fromSequence ?? 1);
  const rows = await linksFrom(ctx, recorder.id, from);
  const previous = from === 1 ? undefined : rows.shift();
  const check = verifyLinks(rows.map(row => ({
    sequence: row.sequence,
    prevHash: row.prevHash,
    hash: row.hash,
    unavailableFrom: row.kind === 'sensitive_event' && row.payload?.event === 'sequence_recovered'
      && row.payload.to === row.sequence - 1 && typeof row.payload.from === 'number'
      ? row.payload.from
      : undefined,
    recomputed: row.disposedAt !== null
      ? null
      : hashOf({ organizationId: ctx.organization.id, recorderId: recorder.id, sequence: row.sequence, kind: row.kind, recordedAt: row.recordedAt, payload: row }, row.prevHash),
  })), from === 1 ? 1 : from, previous?.hash);
  const last = check.valid ? check.head?.sequence ?? previous?.sequence ?? 0 : 0;
  if (check.valid && recorder.highWaterMark > last && from <= recorder.highWaterMark) {
    return { valid: false, sequence: Math.max(from, last + 1), problem: 'gap', recorderId: recorder.id };
  }
  return { ...check, recorderId: recorder.id };
});

async function linksFrom(ctx: OperationContext, recorderId: Id, from: number): Promise<JournalRow[]> {
  return ctx.tx.select().from(timeclockJournal)
    .where(and(
      eq(timeclockJournal.organizationId, ctx.organization.id),
      eq(timeclockJournal.recorderId, recorderId),
      gte(timeclockJournal.sequence, from === 1 ? 1 : from - 1),
    ))
    .orderBy(asc(timeclockJournal.sequence));
}
