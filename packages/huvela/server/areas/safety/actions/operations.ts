import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { linkedPersonOf, scopesOf } from '../../../kernel/access';
import type { SummaryFilter } from '../../../kernel/action-plans';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, newId, type Id } from '../../../kernel/ids';
import { people, type MergeRepoint } from '../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { cancelChecklist, openChecklist, reschedule } from '../../../kernel/tasks';
import { LocalDate, today } from '../../../kernel/time';
import { permission, required, rule, tenant } from '../exposure/store';
import { safetyGroup } from '../exposure/schema';
import { controlLevels, type ControlLevel } from '../occurrences/domain';
import { nonblank } from '../occurrences/records';
import { safetyInvestigation, safetyOccurrence, safetyOccurrenceReporter } from '../occurrences/schema';
import { originKinds, safetyAction as t, safetyInspection, safetyNoticeFollowup, type OriginKind, type Verification } from './schema';

export const MANAGE_ACTIONS = 'huvela.safety.actions_manage';
export const VIEW_ACTIONS = 'huvela.safety.view';
export const actionKind = defineSubjectKind('safety_action');
export const sameDay = { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after', shift: 'none' } as const;
const openStates = ['open', 'done'] as const;
type Action = typeof t.$inferSelect;
const actionSubject = (row: Pick<Action, 'id' | 'legalEntityId'>) => ({ kind: actionKind, id: row.id, legalEntityId: row.legalEntityId });
export const safetyOccurrenceMerge: MergeRepoint = {
  module: 'safety', moves: [t.ownerPersonId], keeps: [safetyInspection.inspectorPersonId, safetyOccurrenceReporter.personId],
  async repoint(ctx, { from, to }) {
    const changed = await ctx.tx.update(t).set({ ownerPersonId: to, version: sql`${t.version} + 1` }).where(and(tenant(ctx, t), eq(t.ownerPersonId, from))).returning({ id: t.id, legalEntityId: t.legalEntityId });
    for (const row of changed) await recordAuditEvent(ctx, { action: 'safety.action.owner_repointed', subject: actionSubject(row), changes: [{ table: t, id: row.id, fields: [t.ownerPersonId] }] });
  },
};
export const actionTitle = (level: ControlLevel) => `huvela.safetyActions.controls.${level}`;

export async function manageEstablishment(ctx: OperationContext, establishmentId: Id) {
  permission(ctx, MANAGE_ACTIONS);
  const establishment = await getEstablishment(ctx, { id: establishmentId });
  if (ctx.actor.kind !== 'machine') {
    const scope = await scopesOf(ctx, { capability: MANAGE_ACTIONS });
    if (!scope.scopes.some(s => s.unitIds === null && (s.legalEntityIds === null || s.legalEntityIds.includes(establishment.legalEntityId)))) rule('action_scope', 'no_access');
  }
  return establishment;
}

export interface Correction {
  ownerPersonId: Id;
  dueOn: LocalDate;
  controlLevel: ControlLevel;
  exposureGroupId?: Id;
  verification?: { required: boolean; afterDays: number };
}
interface OpenInput extends Correction { establishmentId: Id; origin: { kind: OriginKind; ref: Id } }

async function checkOrigin(ctx: OperationContext, input: OpenInput) {
  const { kind, ref } = input.origin;
  if (!originKinds.includes(kind)) rule('action_origin', 'invalid_input');
  if (kind === 'occurrence' || kind === 'investigation') {
    const [investigation] = kind === 'investigation' ? await ctx.tx.select().from(safetyInvestigation).where(and(tenant(ctx, safetyInvestigation), eq(safetyInvestigation.id, ref))) : [];
    const o = safetyOccurrence;
    const [row] = await ctx.tx.select().from(o).where(and(tenant(ctx, o), eq(o.id, investigation?.occurrenceId ?? ref), eq(o.establishmentId, input.establishmentId))).for('update');
    if (!row || (kind === 'investigation' && !investigation) || !['triaged', 'closed'].includes(row.state) || row.kind === 'occupational_disease') rule('action_origin_unavailable');
  }
  if (kind === 'inspection' || kind === 'authority_notice') {
    const table = kind === 'inspection' ? safetyInspection : safetyNoticeFollowup;
    if (!(await ctx.tx.select({ id: table.id }).from(table).where(and(tenant(ctx, table), eq(table.id, ref), eq(table.establishmentId, input.establishmentId)))).length) rule('action_origin_unavailable');
  }
}

async function create(ctx: CommandContext, input: OpenInput, successorOf?: Id) {
  const establishment = await manageEstablishment(ctx, input.establishmentId);
  if (!successorOf) await checkOrigin(ctx, input);
  if (!controlLevels.includes(input.controlLevel) || !LocalDate.is(input.dueOn)) rule('invalid_action', 'invalid_input');
  const verification = input.verification ?? { required: true, afterDays: 0 };
  if (!Number.isInteger(verification.afterDays) || verification.afterDays < 0 || verification.afterDays > 3650) rule('verification_interval', 'invalid_input');
  if (!(await people(ctx).displayNames(ctx, { personIds: [input.ownerPersonId], purpose: 'everyday' })).has(input.ownerPersonId)) rule('action_owner', 'invalid_input');
  if (input.exposureGroupId && !(await ctx.tx.select({ id: safetyGroup.id }).from(safetyGroup).where(and(tenant(ctx, safetyGroup), eq(safetyGroup.id, input.exposureGroupId), eq(safetyGroup.establishmentId, establishment.id)))).length) rule('action_exposure_group', 'invalid_input');
  const id = newId();
  const subject = actionSubject({ id, legalEntityId: establishment.legalEntityId });
  const owner = { kind: 'person' as const, personId: input.ownerPersonId };
  const checklist = await openChecklist(ctx, {
    definition: { key: 'safety.action', name: 'Safety Action', nameKey: 'huvela.safetyActions.title', fallback: owner,
      items: [{ key: 'action', title: 'Safety Action', titleKey: actionTitle(input.controlLevel), owner, due: { anchor: 'due_on', rule: sameDay }, evidence: { kind: 'none' } }],
    },
    origin: { area: 'safety', ref: id }, anchors: { due_on: input.dueOn }, subject,
  });
  const [row] = await ctx.tx.insert(t).values({
    id, organizationId: ctx.organization.id, legalEntityId: establishment.legalEntityId, establishmentId: establishment.id,
    originKind: input.origin.kind, originRef: input.origin.ref, controlLevel: input.controlLevel, exposureGroupId: input.exposureGroupId,
    ownerPersonId: input.ownerPersonId, dueOn: input.dueOn, originalDueOn: input.dueOn, listId: checklist.listId, taskId: checklist.tasks[0]!.taskId,
    state: 'open', evidence: [], verificationRequired: verification.required, verificationAfterDays: verification.afterDays, successorOf, version: 1,
  }).returning();
  await recordAuditEvent(ctx, { action: 'safety.action.opened', subject, changes: [{ table: t, id, fields: [t.state, t.taskId, t.dueOn] }] });
  return row!;
}

export const openAction = defineCommand('safety.openAction', (ctx, input: OpenInput) => create(ctx, input));

async function lock(ctx: CommandContext, id: Id, allowOwner = false) {
  const row = required((await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id))).for('update'))[0], 'action');
  if (!(allowOwner && ctx.can('huvela.self.use') && await linkedPersonOf(ctx) === row.ownerPersonId)) await manageEstablishment(ctx, row.establishmentId);
  ctx.expectVersion(row.version);
  return row;
}

async function update(ctx: CommandContext, row: Action, patch: Partial<typeof t.$inferInsert>, action: string) {
  const [saved] = await ctx.tx.update(t).set({ ...patch, version: row.version + 1 }).where(and(tenant(ctx, t), eq(t.id, row.id))).returning();
  await recordAuditEvent(ctx, { action: `safety.action.${action}`, subject: actionSubject(row), changes: [{ table: t, id: row.id, fields: [t.state, t.dueOn, t.result] }] });
  return saved!;
}

async function endTask(ctx: CommandContext, row: Action, reason: string) {
  try {
    await cancelChecklist(ctx, { listId: row.listId, reason });
  }
  catch (error) {
    if (!(error instanceof HuvelaError) || error.i18nKey !== 'huvela.tasks.errors.list_not_open') throw error;
  }
}

export const rescheduleAction = defineCommand('safety.rescheduleAction', async (ctx, input: { id: Id; dueOn: LocalDate; reason?: string }) => {
  const row = await lock(ctx, input.id);
  if (row.state !== 'open') rule('action_not_open');
  if (!LocalDate.is(input.dueOn)) rule('invalid_action_due', 'invalid_input');
  try {
    await reschedule(ctx, { listId: row.listId, anchors: { due_on: input.dueOn }, dryRun: false, reason: input.reason });
  }
  catch (error) {
    if (!(error instanceof HuvelaError) || error.i18nKey !== 'huvela.tasks.errors.list_not_open') throw error;
  }
  return update(ctx, row, { dueOn: input.dueOn }, 'rescheduled');
});

export async function checkEvidence(ctx: OperationContext, legalEntityId: Id, ids: Id[]) {
  for (const id of ids) {
    const doc = await getDocument(ctx, { id });
    if (doc.legalEntityId !== legalEntityId || doc.personId || doc.relationshipId || doc.dataClass.startsWith('health_')) rule('action_evidence_scope');
  }
}

export const completeAction = defineCommand('safety.completeAction', async (ctx, input: { id: Id; evidence?: Id[] }) => {
  const row = await lock(ctx, input.id, true);
  if (row.state !== 'open') rule('action_not_open');
  await checkEvidence(ctx, row.legalEntityId, input.evidence ?? []);
  await endTask(ctx, row, 'Safety Action completed');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  return update(ctx, row, { state: 'done', evidence: input.evidence ?? [], verificationDueOn: LocalDate.addDays(today(ctx.clock, entity.timeZone), row.verificationAfterDays) }, 'completed');
});

export const verifyAction = defineCommand('safety.verifyAction', async (ctx, input: { id: Id; result: Verification; successorDueOn?: LocalDate }) => {
  const row = await lock(ctx, input.id);
  if (row.state !== 'done') rule('action_not_done');
  if (!['effective', 'partial', 'ineffective'].includes(input.result)) rule('verification_result', 'invalid_input');
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  if (row.verificationDueOn && row.verificationDueOn > today(ctx.clock, entity.timeZone)) rule('verification_too_early');
  let successorId: Id | null = null;
  if (input.result === 'ineffective') {
    if (!input.successorDueOn) rule('successor_due_required', 'invalid_input');
    const newAction = await create(ctx, { ...row, origin: { kind: row.originKind, ref: row.originRef }, exposureGroupId: row.exposureGroupId ?? undefined, dueOn: input.successorDueOn, verification: { required: row.verificationRequired, afterDays: row.verificationAfterDays } }, row.id);
    successorId = newAction.id;
  }
  const saved = await update(ctx, row, { state: input.result === 'ineffective' ? 'ineffective' : 'verified', result: input.result }, 'verified');
  return { ...saved, successorId, followUpSuggested: input.result === 'partial' };
});

export const cancelAction = defineCommand('safety.cancelAction', async (ctx, input: { id: Id; reason: string }) => {
  const row = await lock(ctx, input.id);
  if (row.state !== 'open') rule('action_not_open');
  await endTask(ctx, row, nonblank(input.reason, 'action_cancel_reason'));
  return update(ctx, row, { state: 'cancelled' }, 'cancelled');
});

interface ActionFilter { status?: SummaryFilter['status']; id?: Id; establishmentId?: Id }

export const actions = defineQuery('safety.actions', async (ctx, input: ActionFilter) => {
  const viewer = ctx.can(VIEW_ACTIONS) && ctx.actor.kind !== 'machine' ? await scopesOf(ctx, { capability: VIEW_ACTIONS }) : null;
  const me = ctx.can('huvela.self.use') ? await linkedPersonOf(ctx) : null;
  if (!viewer && !me && ctx.actor.kind !== 'machine') return [];
  const rows = await ctx.tx.select().from(t).where(and(tenant(ctx, t),
    ctx.actor.kind === 'machine' ? undefined : or(viewer?.where({ legalEntity: t.legalEntityId }), me ? eq(t.ownerPersonId, me) : undefined),
    input.id ? eq(t.id, input.id) : undefined, input.establishmentId ? eq(t.establishmentId, input.establishmentId) : undefined,
    input.status === 'open' ? inArray(t.state, [...openStates]) : input.status === 'closed' ? inArray(t.state, ['verified', 'ineffective', 'cancelled']) : undefined,
  )).orderBy(t.dueOn, t.id).limit(200);
  return Promise.all(rows.map(async ({ organizationId: _org, ...row }) => {
    const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
    const on = today(ctx.clock, entity.timeZone);
    return { ...row, titleKey: actionTitle(row.controlLevel), overdue: row.state === 'open' ? row.dueOn < on : row.state === 'done' && row.verificationRequired && row.verificationDueOn !== null && row.verificationDueOn < on };
  }));
});

export async function actionSummaries(ctx: OperationContext, filter: SummaryFilter) {
  const rows = await actions(ctx, { status: filter.status });
  return rows.map(row => ({ id: row.id, title: row.titleKey, state: row.state, stateLabelKey: `huvela.safetyActions.states.${row.state}`,
    open: row.state === 'open' || row.state === 'done', ownerPersonId: row.ownerPersonId, dueOn: row.dueOn, overdue: row.overdue, href: '/huvela/safety/actions',
  }));
}
