/**
 * The flags of a Candidacy: "on hold", with a reason and an optional review date, and "waiting for
 * the candidate". Neither is a stage; each pauses the stage clock only.
 *
 * - `holdCandidacy`, `releaseHold`, `setWaitingForCandidate`: one flag each, raised or lowered by
 *   someone who runs the selection (`huvela.recruiting.manage` inside a Grant), with its audit event.
 * - Every span a flag was up is a row of `recruiting_candidacy_pause`, which the stage clock reads;
 *   the Candidacy carries the flags that are up now. Closing a Candidacy lowers both (`endFlags`).
 */
import { and, eq, isNull } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { actorId, groupErrors, text } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { type CandidacyRow, managedCandidacy } from './access';
import { type PauseKind, holdCheck, releaseCheck, waitingCheck } from './domain/clocks';
import { candidacyKind } from './kinds';
import { recruitingCandidacy, recruitingCandidacyPause } from './schema';

const { refuse } = groupErrors('candidacies');

export interface FlagsResult {
  readonly id: Id;
  readonly state: CandidacyRow['state'];
  readonly onHold: boolean;
  readonly holdReviewOn: LocalDate | null;
  readonly waiting: boolean;
  readonly version: number;
}

/** Who wrote a flag, and the bulk operation it was part of. */
export interface FlagOptions {
  readonly bulkOperationId?: Id | null;
}

const resultOf = (row: CandidacyRow): FlagsResult => ({
  id: row.id,
  state: row.state,
  onHold: row.holdSince !== null,
  holdReviewOn: row.holdReviewOn,
  waiting: row.waitingSince !== null,
  version: row.version,
});

const subjectOf = (row: CandidacyRow) => ({ kind: candidacyKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId });

async function saveFlags(ctx: CommandContext, row: CandidacyRow, values: Partial<typeof recruitingCandidacy.$inferInsert>): Promise<CandidacyRow> {
  const [updated] = await ctx.tx.update(recruitingCandidacy).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, row.id))).returning();
  return updated!;
}

async function raise(ctx: CommandContext, row: CandidacyRow, kind: PauseKind, input: { reason?: string | null; reviewOn?: LocalDate | null }, options: FlagOptions): Promise<Id> {
  const [pause] = await ctx.tx.insert(recruitingCandidacyPause).values({
    organizationId: ctx.organization.id,
    candidacyId: row.id,
    kind,
    fromAt: ctx.clock.now(),
    reason: input.reason ?? null,
    reviewOn: input.reviewOn ?? null,
    setBy: actorId(ctx),
    bulkOperationId: options.bulkOperationId ?? null,
  }).returning({ id: recruitingCandidacyPause.id });
  return pause!.id;
}

/** Lowers the open span of a flag; returns its id, or `null` when none was open. */
async function lower(ctx: CommandContext, row: CandidacyRow, kind: PauseKind): Promise<Id | null> {
  const [pause] = await ctx.tx.update(recruitingCandidacyPause).set({ toAt: ctx.clock.now(), endedBy: actorId(ctx) }).where(and(
    eq(recruitingCandidacyPause.organizationId, ctx.organization.id),
    eq(recruitingCandidacyPause.candidacyId, row.id),
    eq(recruitingCandidacyPause.kind, kind),
    isNull(recruitingCandidacyPause.toAt),
  )).returning({ id: recruitingCandidacyPause.id });
  return pause?.id ?? null;
}

/**
 * Lowers every flag of a Candidacy that is closing and returns the columns to clear, for the close
 * to write with its own update (a closed Candidacy carries no flag).
 */
export async function endFlags(ctx: CommandContext, row: CandidacyRow): Promise<Partial<typeof recruitingCandidacy.$inferInsert>> {
  if (row.holdSince !== null) await lower(ctx, row, 'hold');
  if (row.waitingSince !== null) await lower(ctx, row, 'waiting');
  return { holdSince: null, holdReason: null, holdReviewOn: null, waitingSince: null };
}

export interface HoldInput {
  readonly reason: string;
  /** When to look at it again; not in the past. */
  readonly reviewOn?: LocalDate | null;
}

/** Puts a Candidacy on hold; the command, the bulk operation and the demo come here. */
export async function writeHold(ctx: CommandContext, row: CandidacyRow, input: HoldInput, options: FlagOptions = {}): Promise<FlagsResult> {
  const reason = text(input.reason);
  const reviewOn = input.reviewOn ?? null;
  if (reviewOn !== null && !LocalDate.is(reviewOn)) throw refuse('invalid_input', 'review_date_invalid', ['reviewOn']);
  const check = holdCheck({ state: row.state, onHold: row.holdSince !== null, reason, reviewOn, today: recruitingToday(ctx) });
  if (!check.ok) {
    const field = check.rule === 'review_date_past' ? ['reviewOn'] : check.rule.startsWith('hold_reason') ? ['reason'] : null;
    throw refuse(field ? 'invalid_input' : 'domain_rule_violated', check.rule, field);
  }
  const pause = await raise(ctx, row, 'hold', { reason, reviewOn }, options);
  const updated = await saveFlags(ctx, row, { holdSince: ctx.clock.now(), holdReason: reason, holdReviewOn: reviewOn });
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.held',
    subject: subjectOf(row),
    changes: [
      { table: recruitingCandidacy, id: row.id, fields: [recruitingCandidacy.holdSince, recruitingCandidacy.holdReason, { column: recruitingCandidacy.holdReviewOn, to: reviewOn }] },
      { table: recruitingCandidacyPause, id: pause, fields: [recruitingCandidacyPause.kind, recruitingCandidacyPause.reason] },
    ],
  });
  return resultOf(updated);
}

/** Releases a Candidacy's hold. */
export async function writeRelease(ctx: CommandContext, row: CandidacyRow, _options: FlagOptions = {}): Promise<FlagsResult> {
  const check = releaseCheck({ state: row.state, onHold: row.holdSince !== null });
  if (!check.ok) throw refuse('domain_rule_violated', check.rule);
  const pause = await lower(ctx, row, 'hold');
  const updated = await saveFlags(ctx, row, { holdSince: null, holdReason: null, holdReviewOn: null });
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.hold_released',
    subject: subjectOf(row),
    changes: [
      { table: recruitingCandidacy, id: row.id, fields: [recruitingCandidacy.holdSince, recruitingCandidacy.holdReason] },
      ...(pause ? [{ table: recruitingCandidacyPause, id: pause, fields: [recruitingCandidacyPause.toAt] }] : []),
    ],
  });
  return resultOf(updated);
}

/** Raises (`waiting: true`) or lowers "waiting for the candidate". */
export async function writeWaiting(ctx: CommandContext, row: CandidacyRow, input: { waiting: boolean }, options: FlagOptions = {}): Promise<FlagsResult> {
  const check = waitingCheck({ state: row.state, waiting: row.waitingSince !== null, to: input.waiting });
  if (!check.ok) throw refuse('domain_rule_violated', check.rule);
  const pause = input.waiting ? await raise(ctx, row, 'waiting', {}, options) : await lower(ctx, row, 'waiting');
  const updated = await saveFlags(ctx, row, { waitingSince: input.waiting ? ctx.clock.now() : null });
  await recordAuditEvent(ctx, {
    action: input.waiting ? 'recruiting.candidacy.waiting_started' : 'recruiting.candidacy.waiting_ended',
    subject: subjectOf(row),
    changes: [
      { table: recruitingCandidacy, id: row.id, fields: [recruitingCandidacy.waitingSince] },
      ...(pause ? [{ table: recruitingCandidacyPause, id: pause, fields: [input.waiting ? recruitingCandidacyPause.fromAt : recruitingCandidacyPause.toAt] }] : []),
    ],
  });
  return resultOf(updated);
}

/** Puts a Candidacy on hold with a reason and an optional review date (send the version last read). */
export const holdCandidacy = defineCommand('recruiting.holdCandidacy', async (ctx, input: { id: Id } & HoldInput): Promise<FlagsResult> =>
  writeHold(ctx, await managedCandidacy(ctx, input.id), input));

/** Releases the hold of a Candidacy (send the version last read). */
export const releaseHold = defineCommand('recruiting.releaseHold', async (ctx, input: { id: Id }): Promise<FlagsResult> =>
  writeRelease(ctx, await managedCandidacy(ctx, input.id)));

/** Marks a Candidacy as waiting for the candidate, or no longer waiting (send the version last read). */
export const setWaitingForCandidate = defineCommand('recruiting.setWaitingForCandidate', async (ctx, input: { id: Id; waiting: boolean }): Promise<FlagsResult> =>
  writeWaiting(ctx, await managedCandidacy(ctx, input.id), input));
