/**
 * Close reasons: why a Candidacy closes, each with its outcome (`hired`, `rejected`, `withdrawn`)
 * and its class (`person`, `process`, `candidate`), and whether a note is required. An Organization
 * adds its own and retires any; a reason's code, outcome and class never change once created,
 * because closed Candidacies keep pointing at it. The starter reasons are reference defaults and
 * take their names from the locale files until the Organization names them.
 */
import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { CLOSE_OUTCOMES, type CloseOutcome, REASON_CLASSES, type ReasonClass, STARTER_CLOSE_REASONS, outcomeFitsClass } from './domain/model';
import { groupErrors, text } from './errors';
import { RECRUITING_CONFIGURE, closeReasonKind } from './kinds';
import { recruitingCloseReason } from './schema';

const { refuse, notFound, noPermission } = groupErrors('configuration');

const CODE = /^[a-z][a-z0-9_]{1,59}$/;

/** The codes the defaults ship: their name may stay empty. */
const STARTER_CODES = new Set(STARTER_CLOSE_REASONS.map(reason => reason.code));

export interface CloseReasonInput {
  /** Absent: a new reason, which needs every field. */
  readonly id?: Id | null;
  readonly code?: string | null;
  /** A starter reason may keep `null`: its name then comes from the locale files. */
  readonly name?: string | null;
  readonly outcome?: CloseOutcome | null;
  readonly reasonClass?: ReasonClass | null;
  readonly requiresNote?: boolean;
  readonly active?: boolean;
}

export interface CloseReasonView {
  readonly id: Id;
  readonly code: string;
  /** `null`: a starter reason, named by `huvela.recruiting.configuration.close_reasons.<code>`. */
  readonly name: string | null;
  readonly outcome: CloseOutcome;
  readonly reasonClass: ReasonClass;
  readonly requiresNote: boolean;
  readonly active: boolean;
  readonly version: number;
}

type ReasonRow = typeof recruitingCloseReason.$inferSelect;

const viewOf = (row: ReasonRow): CloseReasonView => ({
  id: row.id,
  code: row.code,
  name: row.name,
  outcome: row.outcome,
  reasonClass: row.reasonClass,
  requiresNote: row.requiresNote,
  active: row.active,
  version: row.version,
});

/** Every close reason, by class and code. */
export async function closeReasons(ctx: OperationContext): Promise<CloseReasonView[]> {
  const rows = await ctx.tx.select().from(recruitingCloseReason)
    .where(eq(recruitingCloseReason.organizationId, ctx.organization.id))
    .orderBy(asc(recruitingCloseReason.reasonClass), asc(recruitingCloseReason.code));
  return rows.map(viewOf);
}

/** Writes a reason with its audit event; the command, the defaults and the demo come here. */
export async function writeCloseReason(ctx: CommandContext, input: CloseReasonInput & { readonly starter?: boolean }): Promise<CloseReasonView> {
  const of = ctx.organization.id;
  const name = text(input.name);
  if (name !== null && name.length > 120) throw refuse('invalid_input', 'reason_name_too_long', ['name']);
  if (input.id) {
    const [existing] = await ctx.tx.select().from(recruitingCloseReason)
      .where(and(eq(recruitingCloseReason.organizationId, of), eq(recruitingCloseReason.id, input.id))).for('update');
    if (!existing) throw notFound('close_reason');
    ctx.expectVersion(existing.version);
    if ((input.code && input.code !== existing.code) || (input.outcome && input.outcome !== existing.outcome) || (input.reasonClass && input.reasonClass !== existing.reasonClass)) {
      throw refuse('domain_rule_violated', 'reason_fixed_once_created');
    }
    if (name === null && input.name !== undefined && !STARTER_CODES.has(existing.code)) throw refuse('invalid_input', 'reason_name_required', ['name']);
    const [row] = await ctx.tx.update(recruitingCloseReason).set({
      name: input.name === undefined ? existing.name : name,
      requiresNote: input.requiresNote ?? existing.requiresNote,
      active: input.active ?? existing.active,
      version: existing.version + 1,
    }).where(and(eq(recruitingCloseReason.organizationId, of), eq(recruitingCloseReason.id, existing.id))).returning();
    await recordAuditEvent(ctx, {
      action: 'recruiting.close_reason.changed',
      subject: { kind: closeReasonKind, id: existing.id },
      changes: [{
        table: recruitingCloseReason,
        id: existing.id,
        fields: [
          { column: recruitingCloseReason.name, from: existing.name, to: row!.name },
          { column: recruitingCloseReason.requiresNote, from: existing.requiresNote, to: row!.requiresNote },
          { column: recruitingCloseReason.active, from: existing.active, to: row!.active },
        ],
      }],
    });
    return viewOf(row!);
  }
  const code = input.code?.trim() ?? '';
  if (!CODE.test(code)) throw refuse('invalid_input', 'reason_code_invalid', ['code']);
  if (name === null && !input.starter) throw refuse('invalid_input', 'reason_name_required', ['name']);
  if (!input.outcome || !(CLOSE_OUTCOMES as readonly string[]).includes(input.outcome)) throw refuse('invalid_input', 'reason_outcome_required', ['outcome']);
  if (!input.reasonClass || !(REASON_CLASSES as readonly string[]).includes(input.reasonClass)) throw refuse('invalid_input', 'reason_class_required', ['reasonClass']);
  if (!outcomeFitsClass(input.outcome, input.reasonClass)) throw refuse('invalid_input', 'outcome_class_mismatch', ['outcome']);
  const [taken] = await ctx.tx.select({ id: recruitingCloseReason.id }).from(recruitingCloseReason)
    .where(and(eq(recruitingCloseReason.organizationId, of), eq(recruitingCloseReason.code, code)));
  if (taken) throw refuse('invalid_input', 'reason_code_taken', ['code']);
  const [row] = await ctx.tx.insert(recruitingCloseReason).values({
    organizationId: of,
    code,
    name,
    outcome: input.outcome,
    reasonClass: input.reasonClass,
    requiresNote: input.requiresNote ?? false,
    active: input.active ?? true,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.close_reason.created',
    subject: { kind: closeReasonKind, id: row!.id },
    changes: [{ table: recruitingCloseReason, id: row!.id, fields: [{ column: recruitingCloseReason.code, to: code }, { column: recruitingCloseReason.outcome, to: input.outcome }, { column: recruitingCloseReason.reasonClass, to: input.reasonClass }] }],
  });
  return viewOf(row!);
}

/** Adds, renames, retires or reactivates a close reason (`huvela.recruiting.configure`). */
export const saveCloseReason = defineCommand('recruiting.saveCloseReason', async (ctx, input: CloseReasonInput): Promise<CloseReasonView> => {
  if (!ctx.can(RECRUITING_CONFIGURE)) throw noPermission(RECRUITING_CONFIGURE);
  return writeCloseReason(ctx, input);
});
