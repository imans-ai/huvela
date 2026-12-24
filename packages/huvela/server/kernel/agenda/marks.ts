/**
 * Marks (ADR 0033): done with evidence or a note, or waived with a reason, on an item of a
 * non-authoritative source or of the Organization. The agenda cannot mark an item an authoritative
 * source owns: its truth stays with its owner. A mark follows the item's key, not its date; when an
 * authoritative source later takes the family over, the mark stays as history.
 *
 * Their routes need `huvela.agenda.manage`. Removing a mark keeps the row with who removed it and why.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand } from '../http';
import { type Id, newId } from '../ids';
import type { LocalDate } from '../time';
import { actorUserId, agendaMarkKind, notFound, refuse } from './kinds';
import { type MarkCompletion, type MarkEvidence, agendaMark } from './schema';

type MarkRow = typeof agendaMark.$inferSelect;

export interface MarkView {
  readonly id: Id;
  readonly family: string;
  readonly itemKey: string;
  readonly sourceCode: string;
  readonly completion: MarkCompletion;
  readonly evidence: MarkEvidence | null;
  readonly note: string | null;
  readonly markedBy: string;
  readonly markedAt: string;
  readonly dueOn: LocalDate;
  readonly removedAt: string | null;
  readonly version: number;
}

export const markView = (row: MarkRow): MarkView => ({
  id: row.id,
  family: row.family,
  itemKey: row.itemKey,
  sourceCode: row.sourceCode,
  completion: row.completion,
  evidence: row.evidence ?? null,
  note: row.note,
  markedBy: row.markedBy,
  markedAt: row.markedAt,
  dueOn: row.dueOn,
  removedAt: row.removedAt,
  version: row.version,
});

/** The marks in force on items, keyed `<family>|<key>`: the latest of each not removed. */
export async function marksOf(ctx: OperationContext, items: readonly { family: string; key: string }[]): Promise<Map<string, MarkView>> {
  const found = new Map<string, MarkView>();
  const keys = [...new Set(items.map(item => item.key))];
  for (let start = 0; start < keys.length; start += 500) {
    const rows = await ctx.tx.select().from(agendaMark)
      .where(and(eq(agendaMark.organizationId, ctx.organization.id), inArray(agendaMark.itemKey, keys.slice(start, start + 500)), isNull(agendaMark.removedAt)))
      .orderBy(desc(agendaMark.markedAt));
    for (const row of rows) {
      const key = markKey(row.family, row.itemKey);
      if (!found.has(key)) found.set(key, markView(row));
    }
  }
  return found;
}

export const markKey = (family: string, key: string) => `${family}|${key}`;

/** What the item is, as the agenda read it again inside the command. */
export interface MarkTarget {
  readonly family: string;
  readonly key: string;
  readonly sourceCode: string;
  readonly legalEntityId: Id;
  readonly due: LocalDate;
}

export interface MarkInput {
  readonly completion: MarkCompletion;
  readonly evidence?: MarkEvidence | null;
  /** The note given with done, or the reason given with waived. */
  readonly note?: string | null;
}

/**
 * Writes a mark on an item the caller has found markable. Done needs evidence or a note; waived
 * needs a reason. An item already marked is refused (`already_marked`): remove the mark first.
 * Audit action `agenda.mark.recorded`.
 */
export async function recordMark(ctx: CommandContext, target: MarkTarget, input: MarkInput): Promise<MarkView> {
  const note = input.note?.trim() || null;
  const evidence = input.evidence ?? null;
  if (input.completion === 'waived' && note === null) throw refuse('invalid_input', 'reason_required', 'note');
  if (input.completion === 'done' && note === null && (evidence === null || evidence.kind === 'note')) throw refuse('invalid_input', 'evidence_required', 'evidence');
  if (evidence?.kind === 'link' && !/^https?:\/\//.test(evidence.url)) throw refuse('invalid_input', 'link_invalid', 'evidence.url');
  const existing = await ctx.tx.select({ id: agendaMark.id }).from(agendaMark)
    .where(and(eq(agendaMark.organizationId, ctx.organization.id), eq(agendaMark.family, target.family), eq(agendaMark.itemKey, target.key), isNull(agendaMark.removedAt)))
    .for('update');
  if (existing.length > 0) throw refuse('domain_rule_violated', 'already_marked');
  const [row] = await ctx.tx.insert(agendaMark).values({
    id: newId(),
    organizationId: ctx.organization.id,
    family: target.family,
    itemKey: target.key,
    sourceCode: target.sourceCode,
    legalEntityId: target.legalEntityId,
    dueOn: target.due,
    completion: input.completion,
    evidence,
    note,
    markedBy: actorUserId(ctx),
    markedAt: ctx.clock.now(),
  }).returning() as [MarkRow];
  await recordAuditEvent(ctx, {
    action: 'agenda.mark.recorded',
    subject: { kind: agendaMarkKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{
      table: agendaMark,
      id: row.id,
      fields: [
        { column: agendaMark.itemKey, to: row.itemKey },
        { column: agendaMark.completion, to: row.completion },
        agendaMark.evidence,
        agendaMark.note,
      ],
    }],
  });
  return markView(row);
}

/**
 * Removes a mark: the item is open again. Send the mark's `version` as the expected version; a
 * reason is required. Audit action `agenda.mark.removed`.
 */
export const unmarkItem = defineCommand('agenda.unmarkItem', async (ctx, input: { markId: Id; reason: string }): Promise<MarkView> => {
  const reason = input.reason.trim();
  if (reason === '') throw refuse('invalid_input', 'reason_required', 'reason');
  const [existing] = await ctx.tx.select().from(agendaMark)
    .where(and(eq(agendaMark.organizationId, ctx.organization.id), eq(agendaMark.id, input.markId)))
    .for('update');
  if (!existing) throw notFound('agenda_mark');
  ctx.expectVersion(existing.version);
  if (existing.removedAt !== null) throw refuse('domain_rule_violated', 'mark_removed');
  const [row] = await ctx.tx.update(agendaMark)
    .set({ removedAt: ctx.clock.now(), removedBy: actorUserId(ctx), removalReason: reason, version: sql`${agendaMark.version} + 1` })
    .where(eq(agendaMark.id, existing.id))
    .returning() as [MarkRow];
  await recordAuditEvent(ctx, {
    action: 'agenda.mark.removed',
    subject: { kind: agendaMarkKind, id: row.id, legalEntityId: row.legalEntityId },
    reason,
    changes: [{ table: agendaMark, id: row.id, fields: [agendaMark.removedAt] }],
  });
  return markView(row);
});
