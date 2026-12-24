/**
 * Drafts of identified and confidential admissions: the Respondent's unsent answers, stored on the
 * server so that they resume on any device. One per admission, replaced under its version, deleted
 * when the admission is answered, withdrawn or discarded, and disposed by the engine's due work
 * after 30 days without a save. An anonymous collection never has one: its drafts stay on the
 * device.
 *
 * The command (`saveDraftAnswers`) is in `answering.ts`, beside the viewer's other operations;
 * this file keeps the storage and the disposal.
 */
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import type { CommandContext, OperationContext } from '../http';
import { Id } from '../ids';
import { Duration } from '../quantities';
import { type WorkHandler, cancel, defineWorkKind, schedule } from '../scheduler';
import { Instant } from '../time';
import type { AnswerValue } from './domain/definition';
import { admissionKind } from './kinds';
import { participation, responseDraft } from './schema';

/** Days without a save after which a draft is disposed. */
export const DRAFT_IDLE_DAYS = 30;
const IDLE = Duration.hours(DRAFT_IDLE_DAYS * 24);

/** The disposal of one idle draft, keyed by the draft (a later draft of the same admission is another key). */
export const disposeDraft = defineWorkKind('questionnaire.disposeDraft', z.object({ draftId: Id.schema }));

/** A draft as its Respondent resumes it. */
export interface DraftView {
  readonly answers: Readonly<Record<string, AnswerValue>>;
  /** What the next save passes as `expectedVersion`. */
  readonly version: number;
  readonly savedAt: Instant;
}

const draftKey = (draftId: Id) => `draft:${draftId}`;

/** The draft of an admission, if any. */
export async function draftOf(ctx: OperationContext, participationId: Id): Promise<DraftView | null> {
  const [row] = await ctx.tx.select({ answers: responseDraft.answers, version: responseDraft.version, savedAt: responseDraft.savedAt })
    .from(responseDraft)
    .where(and(eq(responseDraft.organizationId, ctx.organization.id), eq(responseDraft.participationId, participationId)));
  return row ?? null;
}

/**
 * Writes the draft of an admission when `expectedVersion` is its current version (0 when it has
 * none), and moves its disposal to 30 days from now. A save from a stale copy (another device
 * saved in between) is a `version_conflict` naming the current version.
 */
export async function writeDraft(ctx: CommandContext, participationId: Id, answers: Readonly<Record<string, AnswerValue>>, expectedVersion: number): Promise<{ id: Id; draft: DraftView }> {
  const organizationId = ctx.organization.id;
  const [current] = await ctx.tx.select().from(responseDraft)
    .where(and(eq(responseDraft.organizationId, organizationId), eq(responseDraft.participationId, participationId)))
    .for('update');
  const currentVersion = current?.version ?? 0;
  if (expectedVersion !== currentVersion) {
    throw new HuvelaError('version_conflict', { details: { expected: expectedVersion, current: currentVersion } });
  }
  const savedAt = ctx.clock.now();
  const [row] = current
    ? await ctx.tx.update(responseDraft)
        .set({ answers, savedAt, version: sql`${responseDraft.version} + 1` })
        .where(eq(responseDraft.id, current.id))
        .returning()
    : await ctx.tx.insert(responseDraft)
        .values({ organizationId, participationId, answers, savedAt })
        .returning();
  await schedule(ctx, disposeDraft, {
    subject: { kind: admissionKind, id: participationId },
    key: draftKey(row!.id),
    due: Instant.plus(savedAt, IDLE),
    payload: { draftId: row!.id },
  });
  return { id: row!.id, draft: { answers: row!.answers, version: row!.version, savedAt: row!.savedAt } };
}

/** Deletes the draft of an admission and its disposal; whether there was one. */
export async function deleteDraft(ctx: CommandContext, participationId: Id): Promise<boolean> {
  const [deleted] = await ctx.tx.delete(responseDraft)
    .where(and(eq(responseDraft.organizationId, ctx.organization.id), eq(responseDraft.participationId, participationId)))
    .returning({ id: responseDraft.id });
  if (!deleted) return false;
  await cancel(ctx, disposeDraft, { key: draftKey(deleted.id) });
  return true;
}

/** Disposes a draft nobody saved for 30 days; a draft saved since, or already gone, is left alone. */
export const disposeIdleDraft: WorkHandler<{ draftId: Id }> = async (ctx, work) => {
  const [row] = await ctx.tx.select({ id: responseDraft.id, participationId: responseDraft.participationId, savedAt: responseDraft.savedAt })
    .from(responseDraft)
    .where(and(eq(responseDraft.organizationId, ctx.organization.id), eq(responseDraft.id, work.payload.draftId)))
    .for('update');
  if (!row || Instant.compare(Instant.plus(row.savedAt, IDLE), ctx.clock.now()) > 0) return;
  const [admission] = await ctx.tx.select({ personId: participation.personId }).from(participation)
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.id, row.participationId)));
  await ctx.tx.delete(responseDraft).where(eq(responseDraft.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'questionnaire.draft.disposed',
    subject: { kind: admissionKind, id: row.participationId, ...(admission?.personId ? { personId: admission.personId } : {}) },
    changes: [{ table: responseDraft, id: row.id, fields: [responseDraft.savedAt] }],
  });
};
