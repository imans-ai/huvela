import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { requireCycle } from '../cycles/cycles';
import { GOALS_USE, goalKind, notFound, refuse, requirePermission } from '../cycles/kinds';
import { authorityOver } from '../plans/authority';
import { findGoal, ownerFactsOfGoal, subjectOf } from '../plans/goals';
import { goalsGoal, goalsKeyResult } from '../plans/schema';
import { lockSourceGraph } from '../plans/sources';
import { visibleGoals } from '../plans/visibility';
import { reaches } from './domain/graph';
import { goalsLink, linkKinds } from './schema';

export const linkNotice = defineNotificationType({
  key: 'goals.alignment_changed', labelKey: 'huvela.goals_alignment.notice', titleKey: 'huvela.goals_alignment.notice',
  channels: ['in_app'], mandatory: false, sensitivity: 'normal', capability: GOALS_USE,
  link: ({ subject }) => `/huvela/goals/tree?goalId=${subject.id}`,
});

export const linkInput = z.object({ goalId: Id.schema, targetGoalId: Id.schema, kind: z.enum(linkKinds), primary: z.boolean().optional(), targetKeyResultId: Id.schema.nullish() });
export const unlinkInput = z.object({ linkId: Id.schema, reason: z.string().trim().min(1).max(800).optional() });
type LinkRow = typeof goalsLink.$inferSelect;

export function activeLinks(ctx: OperationContext) {
  return ctx.tx.select().from(goalsLink).where(and(eq(goalsLink.organizationId, ctx.organization.id), isNull(goalsLink.removedAt))).orderBy(goalsLink.id);
}

const actorId = (ctx: OperationContext) => ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;

async function notify(ctx: CommandContext, target: NonNullable<Awaited<ReturnType<typeof findGoal>>>, row: LinkRow, action: 'linked' | 'unlinked') {
  const personId = target.ownerPersonId ?? target.accountablePersonId;
  const relationshipId = target.ownerRelationshipId ?? target.accountableRelationshipId;
  const { today } = await accessContext(ctx);
  if (!personId || !relationshipId || target.visibility === 'confidential' || !(await people(ctx).relationshipFacts(ctx, { on: today, relationshipIds: [relationshipId] })).length) return;
  await emit(ctx, {
    type: linkNotice, recipients: [{ personId }], key: `${row.id}:${action}`,
    subject: { kind: goalKind, id: target.id, personId: target.ownerPersonId, relationshipId: target.ownerRelationshipId, legalEntityId: target.ownerLegalEntityId },
  });
}

export async function writeLink(ctx: CommandContext, raw: z.input<typeof linkInput>, seed = false) {
  requirePermission(ctx, GOALS_USE);
  const parsed = linkInput.safeParse(raw);
  if (!parsed.success) throw refuse('invalid_input', 'alignment_input');
  const input = parsed.data;
  await lockSourceGraph(ctx);
  const visible = await visibleGoals(ctx, { kind: 'goals', goalIds: [input.goalId, input.targetGoalId] });
  const target = visible.find(({ row }) => row.id === input.targetGoalId)?.row;
  const source = visible.find(({ row }) => row.id === input.goalId)?.row;
  if (!source || !target || target.visibility === 'confidential' || source.visibility === 'confidential') throw notFound('goal');
  const locked = await findGoal(ctx, source.id, { lock: true });
  if (!locked) throw notFound('goal');
  ctx.expectVersion(locked.version);
  if (!seed && !await authorityOver(ctx, ownerFactsOfGoal(locked), (await accessContext(ctx)).today)) throw refuse('no_access', 'cannot_link_goal');
  if (locked.state === 'cancelled' || target.state === 'cancelled') throw refuse('domain_rule_violated', 'alignment_cancelled');
  if (input.kind === 'depends_on' && (input.primary || input.targetKeyResultId)) throw refuse('invalid_input', 'alignment_input');
  if (input.kind === 'contributes_to' && source.cycleId !== target.cycleId) {
    const child = await requireCycle(ctx, source.cycleId);
    const parent = await requireCycle(ctx, target.cycleId);
    if (parent.startsOn > child.startsOn || parent.endsOn < child.endsOn) throw refuse('domain_rule_violated', 'alignment_cycle_window');
  }
  if (input.targetKeyResultId) {
    const [line] = await ctx.tx.select({ id: goalsKeyResult.id }).from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, target.id), eq(goalsKeyResult.id, input.targetKeyResultId), eq(goalsKeyResult.state, 'active')));
    if (!line) throw refuse('invalid_input', 'unknown_key_result');
  }
  const rows = await activeLinks(ctx);
  if (reaches(rows.map(row => ({ from: row.sourceGoalId, to: row.targetGoalId })), target.id, source.id)) throw refuse('domain_rule_violated', 'alignment_cycle');
  if (rows.some(row => row.sourceGoalId === source.id && row.targetGoalId === target.id && row.kind === input.kind && row.targetKeyResultId === (input.targetKeyResultId ?? null))) throw refuse('domain_rule_violated', 'alignment_exists');
  if (input.primary && rows.some(row => row.sourceGoalId === source.id && row.primary)) throw refuse('domain_rule_violated', 'alignment_primary_exists');
  const [created] = await ctx.tx.insert(goalsLink).values({ organizationId: ctx.organization.id, sourceGoalId: source.id, targetGoalId: target.id, targetKeyResultId: input.targetKeyResultId, kind: input.kind, primary: input.primary ?? false, createdBy: actorId(ctx) }).returning();
  if (!created) throw new Error('Alignment link write returned no row');
  await ctx.tx.update(goalsGoal).set({ version: locked.version + 1 }).where(eq(goalsGoal.id, source.id));
  await recordAuditEvent(ctx, { action: 'goals.alignment.linked', subject: subjectOf(source), changes: [{ table: goalsLink, id: created.id, fields: [goalsLink.kind] }, { table: goalsGoal, id: source.id, fields: [goalsGoal.version] }] });
  if (!seed) await notify(ctx, target, created, 'linked');
  return { id: created.id, version: locked.version + 1 };
}

export const link = defineCommand('goals.link', (ctx, input: z.input<typeof linkInput>) => writeLink(ctx, input));

export const unlink = defineCommand('goals.unlink', async (ctx, raw: z.input<typeof unlinkInput>) => {
  requirePermission(ctx, GOALS_USE);
  const parsed = unlinkInput.safeParse(raw);
  if (!parsed.success) throw refuse('invalid_input', 'alignment_input');
  const input = parsed.data;
  await lockSourceGraph(ctx);
  const [row] = await ctx.tx.select().from(goalsLink).where(and(eq(goalsLink.organizationId, ctx.organization.id), eq(goalsLink.id, input.linkId), isNull(goalsLink.removedAt)));
  if (!row) throw notFound('goal');
  const source = await findGoal(ctx, row.sourceGoalId, { lock: true });
  const target = await findGoal(ctx, row.targetGoalId);
  if (!source || !target) throw notFound('goal');
  const { today } = await accessContext(ctx);
  const from = await authorityOver(ctx, ownerFactsOfGoal(source), today);
  const to = await authorityOver(ctx, ownerFactsOfGoal(target), today);
  if (!from && !to) throw notFound('goal');
  if (!from && !input.reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  ctx.expectVersion(source.version);
  await ctx.tx.update(goalsLink).set({ removedAt: ctx.clock.now(), removedBy: actorId(ctx), removeReason: input.reason ?? null }).where(eq(goalsLink.id, row.id));
  await ctx.tx.update(goalsGoal).set({ version: source.version + 1 }).where(eq(goalsGoal.id, source.id));
  await recordAuditEvent(ctx, { action: 'goals.alignment.unlinked', subject: subjectOf(from ? source : target), ...(input.reason ? { reason: input.reason } : {}), changes: [{ table: goalsLink, id: row.id, fields: [goalsLink.removedAt] }, { table: goalsGoal, id: source.id, fields: [goalsGoal.version] }] });
  await notify(ctx, target, row, 'unlinked');
  return { id: row.id };
});
