import { and, eq } from 'drizzle-orm';
import { linkedPersonOf, scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, defineQuery } from '../../../kernel/http';
import { defineSubjectKind, newId, type Id } from '../../../kernel/ids';
import { completeTask, openChecklist } from '../../../kernel/tasks';
import { LocalDate } from '../../../kernel/time';
import { safetyEnvironment } from '../exposure/schema';
import { permission, rule, tenant } from '../exposure/store';
import { nonblank } from '../occurrences/records';
import { checkEvidence, manageEstablishment, openAction, sameDay, VIEW_ACTIONS, type Correction } from './operations';
import { safetyInspection, safetyNoticeFollowup } from './schema';

export const inspectionKind = defineSubjectKind('safety_inspection');
export const noticeKind = defineSubjectKind('safety_notice_followup');

export const recordInspection = defineCommand('safety.recordInspection', async (ctx, input: {
  establishmentId: Id; environmentId?: Id; inspectorPersonId?: Id; on: LocalDate;
  items: { label: string; result: 'ok' | 'not_ok' | 'not_applicable'; photos?: Id[]; correction?: Correction }[];
}) => {
  const establishment = await manageEstablishment(ctx, input.establishmentId);
  const { legalEntityId } = establishment;
  const linked = ctx.actor.kind === 'machine' ? null : await linkedPersonOf(ctx);
  const inspectorPersonId = input.inspectorPersonId ?? linked;
  if (!inspectorPersonId || (ctx.actor.kind !== 'machine' && linked !== inspectorPersonId)) rule('inspection_inspector', 'no_access');
  if (!LocalDate.is(input.on) || !input.items.length || input.items.length > 50) rule('inspection_items', 'invalid_input');
  if (input.environmentId) {
    const e = safetyEnvironment;
    const [row] = await ctx.tx.select().from(e).where(and(tenant(ctx, e), eq(e.id, input.environmentId), eq(e.establishmentId, establishment.id)));
    if (!row || row.from > input.on || (row.to && row.to <= input.on)) rule('inspection_environment', 'invalid_input');
  }
  for (const item of input.items) {
    if (!['ok', 'not_ok', 'not_applicable'].includes(item.result) || (item.result === 'not_ok') !== Boolean(item.correction)) rule('inspection_result', 'invalid_input');
    await checkEvidence(ctx, legalEntityId, item.photos ?? []);
  }
  const id = newId();
  const subject = { kind: inspectionKind, id, legalEntityId };
  const owner = { kind: 'person' as const, personId: inspectorPersonId };
  const checklist = await openChecklist(ctx, {
    definition: { key: 'safety.inspection', name: 'Safety inspection', nameKey: 'huvela.safetyActions.inspections', fallback: owner,
      items: input.items.map((item, i) => ({ key: `item_${i}`, title: nonblank(item.label, 'inspection_label'), owner, due: { anchor: 'performed_on', rule: sameDay }, evidence: { kind: 'none' } })),
    }, origin: { area: 'safety', ref: id }, anchors: { performed_on: input.on }, subject,
  });
  const results = input.items.map(({ label, result, photos }) => ({ label: label.trim(), result, photos: photos ?? [], actionId: null as Id | null }));
  await ctx.tx.insert(safetyInspection).values({ id, organizationId: ctx.organization.id, legalEntityId, establishmentId: establishment.id, environmentId: input.environmentId, on: input.on, listId: checklist.listId, inspectorPersonId, results });
  const actionIds: Id[] = [];
  for (const [index, item] of input.items.entries()) {
    if (ctx.actor.kind !== 'machine') await completeTask(ctx, { taskId: checklist.tasks[index]!.taskId });
    if (!item.correction) continue;
    const action = await openAction(ctx, { ...item.correction, establishmentId: establishment.id, origin: { kind: 'inspection', ref: id } });
    results[index]!.actionId = action.id;
    actionIds.push(action.id);
  }
  await ctx.tx.update(safetyInspection).set({ results }).where(and(tenant(ctx, safetyInspection), eq(safetyInspection.id, id)));
  await recordAuditEvent(ctx, { action: 'safety.inspection.recorded', subject, changes: [{ table: safetyInspection, id, fields: [safetyInspection.results, safetyInspection.listId] }] });
  return { id, listId: checklist.listId, actionIds };
});

export const recordAuthorityNotice = defineCommand('safety.recordAuthorityNotice', async (ctx, input: {
  establishmentId: Id; authority: string; kind: 'notice' | 'fine' | 'embargo' | 'interdiction'; receivedOn: LocalDate;
  deadlines: LocalDate[]; documents?: Id[]; corrections: Correction[];
}) => {
  const establishment = await manageEstablishment(ctx, input.establishmentId);
  const { legalEntityId } = establishment;
  if (!['notice', 'fine', 'embargo', 'interdiction'].includes(input.kind) || !LocalDate.is(input.receivedOn) || !input.deadlines.length || !input.corrections.length || input.deadlines.some(date => !LocalDate.is(date))) rule('authority_notice_details', 'invalid_input');
  await checkEvidence(ctx, legalEntityId, input.documents ?? []);
  const [row] = await ctx.tx.insert(safetyNoticeFollowup).values({ organizationId: ctx.organization.id, establishmentId: establishment.id, legalEntityId, authority: nonblank(input.authority, 'authority_required'), kind: input.kind, receivedOn: input.receivedOn, deadlines: input.deadlines, documents: input.documents ?? [] }).returning();
  const id = row!.id;
  const actionIds: Id[] = [];
  for (const correction of input.corrections) actionIds.push((await openAction(ctx, { ...correction, establishmentId: establishment.id, origin: { kind: 'authority_notice', ref: id } })).id);
  await recordAuditEvent(ctx, { action: 'safety.authority_notice.recorded', subject: { kind: noticeKind, id, legalEntityId }, changes: [{ table: safetyNoticeFollowup, id, fields: [safetyNoticeFollowup.kind, safetyNoticeFollowup.receivedOn] }] });
  return { id, actionIds };
});

export const inspections = defineQuery('safety.inspections', async (ctx, _input: Record<string, never>) => {
  permission(ctx, VIEW_ACTIONS);
  const scope = ctx.actor.kind === 'machine' ? null : await scopesOf(ctx, { capability: VIEW_ACTIONS });
  const t = safetyInspection;
  return ctx.tx.select({ id: t.id, on: t.on, results: t.results }).from(t).where(and(tenant(ctx, t), scope?.where({ legalEntity: t.legalEntityId }))).orderBy(t.on, t.id).limit(200);
});

export const notices = defineQuery('safety.notices', async (ctx, _input: Record<string, never>) => {
  permission(ctx, VIEW_ACTIONS);
  const scope = ctx.actor.kind === 'machine' ? null : await scopesOf(ctx, { capability: VIEW_ACTIONS });
  const t = safetyNoticeFollowup;
  return ctx.tx.select({ id: t.id, authority: t.authority, kind: t.kind, receivedOn: t.receivedOn, deadlines: t.deadlines }).from(t).where(and(tenant(ctx, t), scope?.where({ legalEntity: t.legalEntityId }))).orderBy(t.receivedOn, t.id).limit(200);
});
