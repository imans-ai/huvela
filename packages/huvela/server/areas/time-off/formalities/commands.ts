/**
 * Completing Absence Formalities (ADR 0034).
 *
 * - `completeFormality`: HR records locally, with evidence (a Document or a reference), a step done
 *   outside Huvela or while the owning area does not exist; it stays distinguishable from an
 *   authoritative completion ("recorded outside Huvela").
 * - `waiveFormality`: HR decides a step does not apply, with the reason.
 * - `completeFormalityAuthoritatively`: the area that owns the act (payroll, the obligations area,
 *   occupational health, the vacation notice of time off) completes it, under the completer it
 *   registered for the code, with the evidence it holds.
 *
 * A completed filing keeps the fingerprint of what it reported; a later change reopens it.
 */
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import type { DataClass } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { storeDocument } from '../../../kernel/documents';
import type { UploadedFile } from '../../../kernel/documents';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { type CompletionMode, type FormalityState, isActionable } from './domain/formalities';
import { notFound, refuse } from './errors';
import { formalityCompleted } from './events';
import { MANAGE, formalityKind } from './kinds';
import { formalityCompleter } from './ports';
import { type FormalityRow, timeOffFormality } from './schema';
import { filingFingerprintOf } from './sync';

export interface FormalityResult {
  readonly id: Id;
  readonly state: FormalityState;
  readonly completion: CompletionMode | null;
  readonly version: number;
}

const resultOf = (row: FormalityRow): FormalityResult => ({ id: row.id, state: row.state, completion: row.completion, version: row.version });

const actorOf = (ctx: CommandContext): string | null => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

async function lockFormality(ctx: CommandContext, id: Id): Promise<FormalityRow> {
  const [row] = await ctx.tx.select().from(timeOffFormality)
    .where(and(eq(timeOffFormality.organizationId, ctx.organization.id), eq(timeOffFormality.id, id)))
    .for('update');
  if (!row) throw notFound();
  return row;
}

/** A step about a person is written under the person's population and the class its code reveals; a Collective Absence's under the Permission. */
async function authorizeFormality(ctx: CommandContext, row: FormalityRow): Promise<void> {
  if (row.personId === null) {
    if (!ctx.can(MANAGE)) throw refuse('no_access', 'manage_required');
    return;
  }
  const classes: DataClass[] = row.sensitive ? ['time', 'health_occupational'] : ['time'];
  await authorize(ctx, { capability: MANAGE, subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes });
}

const subjectOf = (row: FormalityRow) => ({
  kind: formalityKind,
  id: row.id,
  legalEntityId: row.legalEntityId,
  ...(row.personId ? { personId: row.personId } : {}),
  ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
});

async function finish(ctx: CommandContext, row: FormalityRow, values: Partial<typeof timeOffFormality.$inferInsert>, action: string, reason?: string): Promise<FormalityRow> {
  const fingerprint = row.kind === 'filing' && row.absenceId && values.state === 'done' ? await filingFingerprintOf(ctx, row.absenceId) : row.fingerprint;
  const [updated] = await ctx.tx.update(timeOffFormality).set({
    ...values,
    fingerprint,
    completedAt: ctx.clock.now(),
    completedBy: actorOf(ctx),
    version: row.version + 1,
  }).where(eq(timeOffFormality.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action,
    subject: subjectOf(row),
    ...(reason ? { reason } : {}),
    changes: [{ table: timeOffFormality, id: row.id, fields: [{ column: timeOffFormality.state, from: row.state, to: values.state ?? row.state }, timeOffFormality.completion, timeOffFormality.evidenceReference] }],
  });
  await publish(ctx, formalityCompleted, {
    subject: { kind: formalityKind, id: row.id },
    legalEntityId: row.legalEntityId,
    data: { formalityId: row.id, absenceId: row.absenceId, collectiveAbsenceId: row.collectiveAbsenceId, legalEntityId: row.legalEntityId },
  });
  return updated!;
}

export interface CompleteFormalityInput {
  readonly formalityId: Id;
  /** A reference to what proves it (a protocol, a receipt number of a filing made outside Huvela). */
  readonly evidenceReference?: string | null;
  /** The proof as a file, stored as a Document of the person. */
  readonly evidence?: UploadedFile | null;
  readonly note?: string | null;
}

/**
 * Records a step done outside Huvela with its evidence (the command's write path, also the demo's,
 * which runs without a Grant); access and the version are the caller's.
 */
export async function recordLocally(ctx: CommandContext, row: FormalityRow, input: Omit<CompleteFormalityInput, 'formalityId'>): Promise<FormalityRow> {
  if (!isActionable(row.state)) throw refuse('domain_rule_violated', 'not_open');
  const reference = input.evidenceReference?.trim().slice(0, 200) || null;
  if (!reference && !input.evidence) throw refuse('invalid_input', 'evidence_required', ['evidenceReference']);
  let documentId: Id | null = null;
  if (input.evidence) {
    const stored = await storeDocument(ctx, {
      type: 'other',
      personId: row.personId,
      relationshipId: row.relationshipId,
      legalEntityId: row.legalEntityId,
      dataClass: row.sensitive ? 'health_occupational' : 'employment',
      file: input.evidence,
    });
    documentId = stored.id;
  }
  return finish(ctx, row, {
    state: 'done',
    completion: 'recorded_locally',
    evidenceReference: reference,
    evidenceDocumentId: documentId,
    note: input.note?.trim().slice(0, 1000) || null,
  }, 'time-off.formality.recorded_locally');
}

/** HR records a step done outside Huvela (send its version): evidence is required, the completion stays "recorded locally". */
export const completeFormality = defineCommand('time-off.completeFormality', async (ctx, input: CompleteFormalityInput): Promise<FormalityResult> => {
  const row = await lockFormality(ctx, input.formalityId);
  ctx.expectVersion(row.version);
  await authorizeFormality(ctx, row);
  return resultOf(await recordLocally(ctx, row, input));
});

/** HR decides a step does not apply (send its version), with the reason. */
export const waiveFormality = defineCommand('time-off.waiveFormality', async (ctx, input: { formalityId: Id; reason: string }): Promise<FormalityResult> => {
  const row = await lockFormality(ctx, input.formalityId);
  ctx.expectVersion(row.version);
  await authorizeFormality(ctx, row);
  if (!isActionable(row.state)) throw refuse('domain_rule_violated', 'not_open');
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const updated = await finish(ctx, row, { state: 'waived', completion: null, note: reason.slice(0, 1000) }, 'time-off.formality.waived', reason);
  return resultOf(updated);
});

export interface AuthoritativeCompletionInput {
  readonly absenceId: Id;
  readonly code: string;
  /** What the owning area holds as proof: its record's id or receipt, as text. */
  readonly evidenceReference: string;
}

/**
 * The owning area completes a step it registered a completer for: the payment by payroll, the
 * filing by the obligations area, the return exam by occupational health, the vacation notice by
 * time off. A step already done is left as it is.
 */
export async function completeFormalityAuthoritatively(ctx: CommandContext, input: AuthoritativeCompletionInput): Promise<FormalityResult | null> {
  if (!formalityCompleter(input.code)) throw refuse('domain_rule_violated', 'no_completer', null, { code: input.code });
  const [row] = await ctx.tx.select().from(timeOffFormality).where(and(
    eq(timeOffFormality.organizationId, ctx.organization.id),
    eq(timeOffFormality.absenceId, input.absenceId),
    eq(timeOffFormality.code, input.code),
  )).for('update');
  if (!row) return null;
  if (!isActionable(row.state)) return resultOf(row);
  const updated = await finish(ctx, row, { state: 'done', completion: 'authoritative', evidenceReference: input.evidenceReference.slice(0, 200) }, 'time-off.formality.completed');
  return resultOf(updated);
}
