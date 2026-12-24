/**
 * Substitutes (ADR 0007): a dated stand-in for an approver, for every Request Type or some. A
 * Substitute only decides Approval Cases, inside the period and the types given; they get no
 * population and no data beyond the case they decide. Stored here, audited, ended rather than
 * changed.
 *
 * - `setSubstitute`: an approver names their own Substitute (the approver defaults to the actor's
 *   linked Person); naming one for someone else needs `huvela.approvals.manage`. Nobody is their
 *   own Substitute.
 * - `endSubstitute`: by the approver, the Substitute or a manager of approvals (send the version).
 * - `listSubstitutes`: the actor's own (as approver or Substitute), and every one for a manager.
 */
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type ListPage, type OperationContext, defineCommand, defineQuery, matchesWords, pageOf, searchWords } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import { substituteCovers } from './domain/cases';
import { actorUserId, refuse } from './engine';
import { approvalsToday, approverSubstituteKind } from './kinds';
import { requestType } from './ports';
import { approverSubstitute } from './schema';

type SubstituteRow = typeof approverSubstitute.$inferSelect;

export interface SubstituteView {
  readonly id: Id;
  readonly approverPersonId: Id;
  readonly approverName: string | null;
  readonly substitutePersonId: Id;
  readonly substituteName: string | null;
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly requestTypes: readonly string[] | null;
  readonly reason: string | null;
  /** `scheduled`, `in_force`, `past` or `ended`. */
  readonly state: 'scheduled' | 'in_force' | 'past' | 'ended';
  readonly version: number;
}

const MANAGE = 'huvela.approvals.manage';

async function viewsOf(ctx: OperationContext, rows: readonly SubstituteRow[]): Promise<SubstituteView[]> {
  const ids = [...new Set(rows.flatMap(row => [row.approverPersonId, row.substitutePersonId]))];
  const names = ids.length > 0 ? await people(ctx).displayNames(ctx, { personIds: ids, purpose: 'everyday' }) : new Map<Id, string>();
  const today = approvalsToday(ctx);
  return rows.map(row => ({
    id: row.id,
    approverPersonId: row.approverPersonId,
    approverName: names.get(row.approverPersonId) ?? null,
    substitutePersonId: row.substitutePersonId,
    substituteName: names.get(row.substitutePersonId) ?? null,
    from: row.from,
    to: row.to,
    requestTypes: row.requestTypes,
    reason: row.reason,
    state: row.endedAt !== null ? 'ended' : today < row.from ? 'scheduled' : today > row.to ? 'past' : 'in_force',
    version: row.version,
  }));
}

/** The approvers a Person stands in for today, for a Request Type. */
export async function substitutedFor(ctx: OperationContext, input: { substitutePersonId: Id; requestType: string }): Promise<Id[]> {
  const today = approvalsToday(ctx);
  const rows = await ctx.tx.select().from(approverSubstitute)
    .where(and(eq(approverSubstitute.organizationId, ctx.organization.id), eq(approverSubstitute.substitutePersonId, input.substitutePersonId), isNull(approverSubstitute.endedAt)));
  return rows
    .filter(row => substituteCovers({ ...row, ended: false }, { approverPersonId: row.approverPersonId, requestType: input.requestType, on: today }))
    .map(row => row.approverPersonId);
}

/** Every Substitute in force today that `personId` is, with the approvers and types covered. */
export async function substitutionsOf(ctx: OperationContext, personId: Id): Promise<{ approverPersonId: Id; requestTypes: readonly string[] | null }[]> {
  const today = approvalsToday(ctx);
  const rows = await ctx.tx.select().from(approverSubstitute)
    .where(and(eq(approverSubstitute.organizationId, ctx.organization.id), eq(approverSubstitute.substitutePersonId, personId), isNull(approverSubstitute.endedAt)));
  return rows.filter(row => row.from <= today && today <= row.to).map(row => ({ approverPersonId: row.approverPersonId, requestTypes: row.requestTypes }));
}

export interface SubstituteInput {
  /** The approver stood in for; default: the actor's linked Person. */
  readonly approverPersonId?: Id | null;
  readonly substitutePersonId: Id;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** Default: every Request Type. */
  readonly requestTypes?: readonly string[] | null;
  readonly reason?: string | null;
  /** A deterministic id, for demo data. */
  readonly id?: Id;
}

/** Names a dated Substitute for an approver. */
export const setSubstitute = defineCommand('approvals.setSubstitute', async (ctx, input: SubstituteInput): Promise<SubstituteView> => {
  const me = await linkedPersonOf(ctx);
  const approverPersonId = input.approverPersonId ?? me;
  if (!approverPersonId) throw refuse('invalid_input', 'approver_required', 'approverPersonId');
  if (approverPersonId !== me && !ctx.can(MANAGE)) throw new HuvelaError('no_permission', { params: { permission: MANAGE }, message: 'approvals: naming a Substitute for someone else' });
  const names = await people(ctx).displayNames(ctx, { personIds: [input.substitutePersonId], purpose: 'everyday' });
  if (!names.has(input.substitutePersonId)) throw refuse('invalid_input', 'unknown_person', 'substitutePersonId');
  return insertSubstitute(ctx, { ...input, approverPersonId });
});

/** The Substitute itself, once who may name it is settled: for `setSubstitute` and the demo seed. */
export async function insertSubstitute(ctx: CommandContext, input: SubstituteInput & { approverPersonId: Id }): Promise<SubstituteView> {
  const approverPersonId = input.approverPersonId;
  if (approverPersonId === input.substitutePersonId) throw refuse('invalid_input', 'own_substitute', 'substitutePersonId');
  if (input.to < input.from) throw refuse('invalid_input', 'period', 'to');
  if (input.to < approvalsToday(ctx)) throw refuse('invalid_input', 'period_past', 'to');
  const types = input.requestTypes && input.requestTypes.length > 0 ? [...new Set(input.requestTypes)] : null;
  if (types?.some(key => !requestType(key))) throw refuse('invalid_input', 'unknown_request_type', 'requestTypes');
  const [row] = await ctx.tx.insert(approverSubstitute).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    approverPersonId,
    substitutePersonId: input.substitutePersonId,
    from: input.from,
    to: input.to,
    requestTypes: types,
    reason: input.reason?.trim() || null,
    createdBy: actorUserId(ctx) ?? 'system',
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'approvals.approver_substitute.set',
    subject: { kind: approverSubstituteKind, id: row!.id, personId: approverPersonId },
    changes: [{ table: approverSubstitute, id: row!.id, fields: [approverSubstitute.substitutePersonId, approverSubstitute.from, approverSubstitute.to] }],
  });
  return (await viewsOf(ctx, [row!]))[0]!;
}

/** Ends a Substitute early (send the version last read). */
export const endSubstitute = defineCommand('approvals.endSubstitute', async (ctx, input: { id: Id }): Promise<SubstituteView> => {
  const [row] = await ctx.tx.select().from(approverSubstitute)
    .where(and(eq(approverSubstitute.organizationId, ctx.organization.id), eq(approverSubstitute.id, input.id)))
    .for('update');
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'approver_substitute' }, message: 'approvals: no approver_substitute' });
  const me = await linkedPersonOf(ctx);
  const involved = me !== null && (row.approverPersonId === me || row.substitutePersonId === me);
  if (!involved && !ctx.can(MANAGE)) throw new HuvelaError('not_found', { params: { subject: 'approver_substitute' }, message: 'approvals: no approver_substitute' });
  ctx.expectVersion(row.version);
  if (row.endedAt !== null) throw refuse('domain_rule_violated', 'already_ended');
  const [updated] = await ctx.tx.update(approverSubstitute)
    .set({ endedAt: ctx.clock.now(), endedBy: actorUserId(ctx) ?? 'system', version: sql`${approverSubstitute.version} + 1` })
    .where(and(eq(approverSubstitute.organizationId, ctx.organization.id), eq(approverSubstitute.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'approvals.approver_substitute.ended',
    subject: { kind: approverSubstituteKind, id: row.id, personId: row.approverPersonId },
    changes: [{ table: approverSubstitute, id: row.id, fields: [approverSubstitute.endedAt] }],
  });
  return (await viewsOf(ctx, [updated!]))[0]!;
});

export const SUBSTITUTE_STATES = ['scheduled', 'in_force', 'past', 'ended'] as const;

/** What the Substitutes list takes: any of the states and Request Types, names or reason, a period they overlap, the page. */
export interface SubstituteListInput {
  readonly q?: string | null;
  readonly state?: readonly SubstituteView['state'][] | null;
  /** Request Types the Substitute covers (one covering every type always matches). */
  readonly requestType?: readonly string[] | null;
  /** The first and the last day of a period the Substitute's overlaps. */
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

/** The actor's Substitutes (as approver or as Substitute), every one for a manager of approvals, one page at a time, earliest first. */
export const listSubstitutes = defineQuery('approvals.substitutes', async (ctx, input: SubstituteListInput): Promise<ListPage<SubstituteView>> => {
  const me = await linkedPersonOf(ctx);
  const everyone = ctx.can(MANAGE);
  if (!everyone && !me) return pageOf([], input);
  const rows = await ctx.tx.select().from(approverSubstitute)
    .where(and(
      eq(approverSubstitute.organizationId, ctx.organization.id),
      ...(everyone ? [] : [or(eq(approverSubstitute.approverPersonId, me!), eq(approverSubstitute.substitutePersonId, me!))]),
    ))
    .orderBy(asc(approverSubstitute.from), asc(approverSubstitute.createdAt));
  const words = searchWords(input.q);
  const states = input.state ?? [];
  const types = input.requestType ?? [];
  const views = (await viewsOf(ctx, rows)).filter(view =>
    (states.length === 0 || states.includes(view.state))
    && (types.length === 0 || view.requestTypes === null || view.requestTypes.some(type => types.includes(type)))
    && (!input.from || view.to >= input.from)
    && (!input.to || view.from <= input.to)
    && matchesWords(words, view.approverName, view.substituteName, view.reason));
  return pageOf(views, input);
});
