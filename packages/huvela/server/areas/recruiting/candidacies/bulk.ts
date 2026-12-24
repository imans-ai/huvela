/**
 * Bulk operations on Candidacies: move, close with one reason, hold and release, raise or lower
 * "waiting for the candidate", prepare one Message per Candidacy, add or remove a tag, over up to
 * 500 Candidacies in one call.
 *
 * - Each item is the single-item write, with the same guards, in its own transaction, under one
 *   bulk operation id that its transitions and pauses carry; a refusal (a guard, a version that
 *   moved, a Candidacy outside the actor's Grants) is reported for that item and never stops the
 *   others.
 * - `preview: true` is the preflight: every item runs and is rolled back, and the report says what
 *   would be applied and what would be refused, so the form shows the consequence before the
 *   commit. Nothing is written.
 * - The bulk operation itself (who, what, the report by Candidacy id and rule code) is recorded
 *   with its own audit events when it starts and when it ends.
 *
 * `bulk` runs outside any transaction (it opens one per item); from inside a command, as the demo
 * does, `writeBulk` runs every item in the caller's transaction instead.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type Command, type CommandContext, type CommandOptions, type Context, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { actorId, groupErrors, text } from '../configuration/errors';
import { RECRUITING_MANAGE } from '../configuration/kinds';
import type { MessageChannel } from '../messages/domain/render';
import { writeMessage } from '../messages/messages';
import { profilesOf, setTags } from '../talent/profile';
import { managedCandidacy } from './access';
import { writeClose, writeMove } from './candidacies';
import { BULK_ACTIONS, type BulkAction, type BulkCounts, type BulkItemReport, bulkCounts, bulkListProblem } from './domain/bulk';
import { writeHold, writeRelease, writeWaiting } from './flags';
import { bulkOperationKind } from './kinds';
import { recruitingBulkOperation } from './schema';

const { refuse, noPermission } = groupErrors('candidacies');

/** One Candidacy of a bulk call, with the version the screen last read (a newer one is refused for that item). */
export interface BulkItem {
  readonly id: Id;
  readonly version?: number | null;
}

export interface BulkInput {
  readonly action: BulkAction;
  readonly items: readonly BulkItem[];
  /** The preflight: report what would happen, write nothing. */
  readonly preview?: boolean;
  /** `move`: the stage, and an optional reason. */
  readonly stageId?: Id | null;
  /** `move`: why (optional); `hold`: why (required). */
  readonly reason?: string | null;
  /** `close`: the one close reason, with its note where it asks for one. */
  readonly reasonId?: Id | null;
  readonly note?: string | null;
  /** `hold`: when to review it. */
  readonly reviewOn?: LocalDate | null;
  /** `message`: the template and the channel of each prepared Message. */
  readonly templateId?: Id | null;
  readonly channel?: MessageChannel | null;
  /** `add_tag`, `remove_tag`: the tag's code. */
  readonly tag?: string | null;
}

export interface BulkResult {
  /** The bulk operation recorded; `null` for a preview. */
  readonly id: Id | null;
  readonly action: BulkAction;
  readonly preview: boolean;
  readonly items: readonly BulkItemReport[];
  readonly counts: BulkCounts;
}

/** What the action itself needs, whatever the Candidacies. */
function checkInput(input: BulkInput): void {
  if (!(BULK_ACTIONS as readonly string[]).includes(input.action)) throw refuse('invalid_input', 'bulk_action_invalid', ['action']);
  const problem = bulkListProblem(input.items.map(item => item.id));
  if (problem) throw refuse('invalid_input', problem, ['items']);
  const missing = (field: keyof BulkInput, present: boolean) => {
    if (!present) throw refuse('invalid_input', `bulk_${field === 'reasonId' ? 'close_reason' : field === 'reason' ? 'hold_reason' : field}_required`, [field]);
  };
  if (input.action === 'move') missing('stageId', Boolean(input.stageId));
  if (input.action === 'close') missing('reasonId', Boolean(input.reasonId));
  if (input.action === 'hold') missing('reason', text(input.reason) !== null);
  if (input.action === 'message') {
    missing('templateId', Boolean(input.templateId));
    missing('channel', Boolean(input.channel));
  }
  if (input.action === 'add_tag' || input.action === 'remove_tag') missing('tag', text(input.tag) !== null);
}

/** Runs one item: the single-item write with its guards; answers a move's warning. */
async function applyItem(ctx: CommandContext, input: BulkInput, item: BulkItem, bulkOperationId: Id | null): Promise<'backward' | 'skip' | null> {
  const row = await managedCandidacy(ctx, item.id, { expectVersion: false });
  if (item.version !== undefined && item.version !== null && item.version !== row.version) {
    throw new HuvelaError('version_conflict', { details: { expected: item.version, current: row.version } });
  }
  const options = { bulkOperationId };
  switch (input.action) {
    case 'move':
      return (await writeMove(ctx, row, { stageId: input.stageId!, reason: input.reason ?? null }, options)).warning;
    case 'close':
      await writeClose(ctx, row, { reasonId: input.reasonId!, note: input.note ?? null }, undefined, options);
      return null;
    case 'hold':
      await writeHold(ctx, row, { reason: input.reason!, reviewOn: input.reviewOn ?? null }, options);
      return null;
    case 'release':
      await writeRelease(ctx, row, options);
      return null;
    case 'wait':
    case 'stop_waiting':
      await writeWaiting(ctx, row, { waiting: input.action === 'wait' }, options);
      return null;
    case 'message':
      await writeMessage(ctx, row, { templateId: input.templateId!, channel: input.channel! });
      return null;
    case 'add_tag':
    case 'remove_tag': {
      const tag = text(input.tag)!;
      const [profile] = await profilesOf(ctx, [row.personId]);
      const current = profile?.tags ?? [];
      const tags = input.action === 'add_tag' ? [...new Set([...current, tag])] : current.filter(item => item !== tag);
      await setTags(ctx, { personId: row.personId, tags });
      return null;
    }
  }
}

const reportOf = (item: BulkItem, outcome: BulkItemReport['outcome'], warning: 'backward' | 'skip' | null = null): BulkItemReport =>
  ({ candidacyId: item.id, outcome, code: null, rule: null, warning });

function refusalOf(item: BulkItem, error: unknown): BulkItemReport {
  if (HuvelaError.is(error)) {
    const rule = (error.details as { rule?: unknown } | undefined)?.rule;
    return { candidacyId: item.id, outcome: 'refused', code: error.code, rule: typeof rule === 'string' ? rule : null, warning: null };
  }
  throw error;
}

/** What a preflight item throws to roll itself back after it ran. */
class Preflight extends Error {
  readonly warning: 'backward' | 'skip' | null;

  constructor(warning: 'backward' | 'skip' | null) {
    super('recruiting: bulk preflight item rolled back');
    this.warning = warning;
  }
}

interface ItemCall {
  readonly input: BulkInput;
  readonly item: BulkItem;
  readonly bulkOperationId: Id | null;
  readonly preflight: boolean;
}

/** One item in a transaction of its own; a preflight throws to roll it back. */
const bulkItem = defineCommand('recruiting.bulkItem', async (ctx, call: ItemCall): Promise<'backward' | 'skip' | null> => {
  const warning = await applyItem(ctx, call.input, call.item, call.bulkOperationId);
  if (call.preflight) throw new Preflight(warning);
  return warning;
});

async function recordStart(ctx: CommandContext, input: BulkInput): Promise<Id> {
  const [row] = await ctx.tx.insert(recruitingBulkOperation).values({
    organizationId: ctx.organization.id,
    action: input.action,
    actor: actorId(ctx),
    itemCount: input.items.length,
    startedAt: ctx.clock.now(),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.bulk_operation.started',
    subject: { kind: bulkOperationKind, id: row!.id },
    changes: [{ table: recruitingBulkOperation, id: row!.id, fields: [{ column: recruitingBulkOperation.action, to: input.action }, { column: recruitingBulkOperation.itemCount, to: input.items.length }] }],
  });
  return row!.id;
}

async function recordEnd(ctx: CommandContext, id: Id, items: readonly BulkItemReport[]): Promise<BulkCounts> {
  const counts = bulkCounts(items);
  await ctx.tx.update(recruitingBulkOperation).set({ report: items, applied: counts.applied, refused: counts.refused, finishedAt: ctx.clock.now() })
    .where(and(eq(recruitingBulkOperation.organizationId, ctx.organization.id), eq(recruitingBulkOperation.id, id)));
  await recordAuditEvent(ctx, {
    action: 'recruiting.bulk_operation.completed',
    subject: { kind: bulkOperationKind, id },
    changes: [{ table: recruitingBulkOperation, id, fields: [{ column: recruitingBulkOperation.applied, to: counts.applied }, { column: recruitingBulkOperation.refused, to: counts.refused }, recruitingBulkOperation.report] }],
  });
  return counts;
}

const startBulk = defineCommand('recruiting.startBulk', async (ctx, input: BulkInput): Promise<Id> => recordStart(ctx, input));
const finishBulk = defineCommand('recruiting.finishBulk', async (ctx, input: { id: Id; items: readonly BulkItemReport[] }): Promise<BulkCounts> => recordEnd(ctx, input.id, input.items));

async function runBulk(ctx: Context, input: BulkInput, options: CommandOptions = {}): Promise<BulkResult> {
  if (options.expectedVersion !== undefined || options.idempotencyKey !== undefined) throw refuse('invalid_input', 'bulk_versions_per_item');
  if (!ctx.can(RECRUITING_MANAGE)) throw noPermission(RECRUITING_MANAGE);
  checkInput(input);
  const preview = input.preview === true;
  const items: BulkItemReport[] = [];
  const id = preview ? null : await startBulk(ctx, input);
  for (const item of input.items) {
    try {
      const warning = await bulkItem(ctx, { input, item, bulkOperationId: id, preflight: preview });
      items.push(reportOf(item, 'applied', warning));
    }
    catch (error) {
      items.push(error instanceof Preflight ? reportOf(item, 'would_apply', error.warning) : refusalOf(item, error));
    }
  }
  const counts = id === null ? bulkCounts(items) : await finishBulk(ctx, { id, items });
  return { id, action: input.action, preview, items, counts };
}

/**
 * A bulk operation over Candidacies: with `preview`, the preflight; otherwise each item in its own
 * transaction, reported one by one. Item versions travel in `items`, not in `If-Match`.
 */
export const bulk: Command<BulkInput, BulkResult> = Object.freeze(Object.assign(runBulk, { operation: 'recruiting.bulk', kind: 'command' as const }));

/**
 * A bulk operation inside the caller's command (the demo): every item in the same transaction, so
 * a refused item must not have written anything before its guard refused it. No preview.
 */
export async function writeBulk(ctx: CommandContext, input: Omit<BulkInput, 'preview'>): Promise<BulkResult> {
  checkInput(input);
  const id = await recordStart(ctx, input);
  const items: BulkItemReport[] = [];
  for (const item of input.items) {
    try {
      items.push(reportOf(item, 'applied', await applyItem(ctx, input, item, id)));
    }
    catch (error) {
      items.push(refusalOf(item, error));
    }
  }
  const counts = await recordEnd(ctx, id, items);
  return { id, action: input.action, preview: false, items, counts };
}
