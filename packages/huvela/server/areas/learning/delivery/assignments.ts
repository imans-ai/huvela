import { and, desc, eq, getTableColumns, lte, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { audienceMatches, defineAudience, snapshotAudience } from '../../../kernel/audience';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind, deterministicId } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { absent, learningManage, learningView, refuse } from '../catalogue/access';
import { findItem } from '../catalogue/items';
import { learningItemVersion } from '../catalogue/schema';
import { learningCertification } from '../certifications/schema';
import { assignInput, ruleInput } from './model';
import { deliveryActivity } from './privacy';
import { learningAssignment as a, learningEnrolment as e, learningRule as r } from './schema';

export const assignmentKind = defineSubjectKind('learning_assignment');
export const ruleKind = defineSubjectKind('learning_rule');
export const deliveryRunKind = defineSubjectKind('learning_delivery_run');
export const learningSelf = 'huvela.learning.my_records';
export const learningTeam = 'huvela.learning.team';
export const learningRequestPermission = 'huvela.learning.request';
const opened = defineEventType('learning.assignment.opened.v1', z.object({ assignmentId: Id.schema }));
const closed = defineEventType('learning.assignment.closed.v1', z.object({ assignmentId: Id.schema }));
export const dateOf = (ctx: OperationContext) => today(ctx.clock, TimeZone.parse('UTC'));
export const org = (ctx: OperationContext, table: { organizationId: AnyPgColumn<{ data: string; notNull: true }> }) => eq(table.organizationId, ctx.organization.id);
const assignmentScope = (ctx: OperationContext, id: Id) => and(org(ctx, a), eq(a.id, id));
export type Anchor = Pick<typeof a.$inferSelect, 'personId' | 'relationshipId' | 'legalEntityId'>;
type Assignment = typeof a.$inferSelect;
type AssignmentInput = z.output<typeof assignInput>;

export function auditDeliveryRun(ctx: CommandContext, action: string) {
  return recordAuditEvent(ctx, { action, subject: { kind: deliveryRunKind, id: deterministicId('learning:delivery', ctx.organization.id) } });
}

export async function activeRelationship(ctx: OperationContext, relationshipId: Id, on = dateOf(ctx)): Promise<Anchor> {
  const [row] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on });
  if (!row || row.start > on || (row.end && row.end < on)) absent('employment_relationship');
  return { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId };
}

export async function publishedItem(ctx: OperationContext, id: Id) {
  const item = await findItem(ctx, id);
  const v = learningItemVersion;
  const [revision] = await ctx.tx.select().from(v).where(and(org(ctx, v), eq(v.itemId, id))).orderBy(desc(v.number)).limit(1);
  if (item.state !== 'published' || !revision) refuse('learning_item_not_published');
  return revision;
}

export async function validateTarget(ctx: OperationContext, target: AssignmentInput['target'], rule = false) {
  if (target.kind === 'path') {
    const { publishedPath } = await import('../paths/catalogue');
    await publishedPath(ctx, target.id);
    return;
  }
  if (target.kind === 'certification') {
    const [row] = await ctx.tx.select({ id: learningCertification.id }).from(learningCertification)
      .where(and(org(ctx, learningCertification), eq(learningCertification.id, target.id)));
    if (!row) absent('learning_certification');
    return;
  }
  await publishedItem(ctx, target.id);
  if (rule) {
    const c = learningCertification;
    const v = learningItemVersion;
    const [statutory] = await ctx.tx.select({ id: c.id }).from(c).innerJoin(v, and(org(ctx, v), eq(v.itemId, target.id),
      sql`${c.policy}->'grants' @> jsonb_build_array(jsonb_build_object('itemVersionId', ${v.id}::text))`)).where(org(ctx, c)).limit(1);
    if (statutory) refuse('statutory_training_requires_certification');
  }
}

export async function openAssignment(ctx: CommandContext, input: AssignmentInput, anchor: Anchor, assignedOn: LocalDate, auditRetry = false) {
  const path = input.target.kind === 'path' ? await import('../paths/enrolments') : null;
  const { personId, relationshipId, legalEntityId } = anchor;
  const values = { personId, relationshipId, legalEntityId, targetKind: input.target.kind, targetId: input.target.id, origin: input.origin, originRef: input.originRef,
    assignedOn, dueOn: input.dueOn ?? null, reason: input.reason ?? null,
    assignedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId, state: 'open' as const };
  const [inserted] = await ctx.tx.insert(a).values({ organizationId: ctx.organization.id, ...values }).onConflictDoNothing().returning();
  if (inserted) {
    await auditAssignment(ctx, inserted, 'opened');
    await publish(ctx, opened, { subject: { kind: assignmentKind, id: inserted.id }, legalEntityId: anchor.legalEntityId, data: { assignmentId: inserted.id } });
    return path ? path.enrolPath(ctx, inserted) : inserted;
  }
  const [row] = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.relationshipId, anchor.relationshipId), eq(a.targetKind, values.targetKind),
    eq(a.targetId, values.targetId), eq(a.origin, values.origin), eq(a.originRef, values.originRef), eq(a.state, 'open')));
  if (!row) refuse('learning_assignment_changed');
  if (auditRetry) await auditAssignment(ctx, row, 'retained');
  return row;
}

async function auditAssignment(ctx: CommandContext, row: Assignment, action: 'opened' | 'closed' | 'retained') {
  await recordAuditEvent(ctx, { action: `learning.assignment.${action}`, subject: { ...row, kind: assignmentKind, employmentRelationshipId: row.relationshipId },
    changes: [{ table: a, id: row.id, fields: [a.state, a.targetId, a.originRef, a.dueOn] }] });
}

export async function closeAssignment(ctx: CommandContext, row: Assignment, state: 'withdrawn' | 'lapsed' | 'fulfilled') {
  const [changed] = await ctx.tx.update(a).set({ state, version: row.version + 1 }).where(and(assignmentScope(ctx, row.id), eq(a.version, row.version), eq(a.state, 'open'))).returning();
  if (!changed) refuse('learning_assignment_changed');
  await auditAssignment(ctx, changed, 'closed');
  await publish(ctx, closed, { subject: { ...row, kind: assignmentKind }, data: { assignmentId: row.id } });
  if (row.targetKind === 'path') {
    const { withdrawPathSteps } = await import('../paths/enrolments');
    await withdrawPathSteps(ctx, row.id, state === 'lapsed' ? 'lapsed' : 'withdrawn');
  }
  return changed;
}

export const assign = defineCommand('learning.assign', async (ctx, input: z.input<typeof assignInput>) => {
  const parsed = assignInput.parse(input);
  const on = dateOf(ctx);
  const anchor = await activeRelationship(ctx, parsed.relationshipId, on);
  const capability = parsed.origin === 'self' || parsed.origin === 'manager' ? learningRequestPermission : learningManage;
  await authorize(ctx, { capability, subject: anchor, classes: ['development'], selfOnly: parsed.origin === 'self' });
  await validateTarget(ctx, parsed.target);
  return openAssignment(ctx, parsed, anchor, on, true);
});

export const withdrawAssignment = defineCommand('learning.withdrawAssignment', async (ctx, { assignmentId }: { assignmentId: Id }) => {
  const [row] = await ctx.tx.select().from(a).where(assignmentScope(ctx, assignmentId)).for('update');
  if (!row) absent('learning_assignment');
  await authorize(ctx, { capability: learningManage, subject: row, classes: ['development'] });
  ctx.expectVersion(row.version);
  if (row.state !== 'open') refuse('learning_assignment_not_open');
  return closeAssignment(ctx, row, 'withdrawn');
});

async function reconcile(ctx: CommandContext, rule: typeof r.$inferSelect, on: LocalDate) {
  const people = await snapshotAudience(ctx, { version: rule.audienceVersionId, on });
  const cohort = new Set<Id>();
  if (people.length) {
    for (const facts of await relationshipFacts(ctx, { personIds: people, on })) {
      if (!await audienceMatches(ctx, { version: rule.audienceVersionId, on, relationshipId: facts.relationshipId })) continue;
      cohort.add(facts.relationshipId);
      const [fulfilled] = await ctx.tx.select({ id: a.id }).from(a).where(and(org(ctx, a), eq(a.origin, 'rule'), eq(a.originRef, rule.id),
        eq(a.relationshipId, facts.relationshipId), eq(a.targetKind, rule.targetKind), eq(a.targetId, rule.targetId), eq(a.state, 'fulfilled'))).limit(1);
      if (!fulfilled) await openAssignment(ctx, { relationshipId: facts.relationshipId, target: { kind: rule.targetKind, id: rule.targetId },
        origin: 'rule', originRef: rule.id, dueOn: rule.dueDays === null ? undefined : LocalDate.addDays(on, rule.dueDays) }, facts, on);
    }
  }
  if (!rule.keepInSync) return;
  const rows = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.origin, 'rule'), eq(a.originRef, rule.id), eq(a.state, 'open')));
  for (const row of rows) {
    if (cohort.has(row.relationshipId) && row.targetKind === rule.targetKind && row.targetId === rule.targetId) continue;
    const v = learningItemVersion;
    const [started] = await ctx.tx.select({ id: e.id }).from(e).innerJoin(v, and(org(ctx, v), eq(v.id, e.itemVersionId)))
      .where(and(org(ctx, e), eq(e.relationshipId, row.relationshipId), eq(e.state, 'in_progress'), eq(v.itemId, row.targetId))).limit(1);
    if (!started) await closeAssignment(ctx, row, 'lapsed');
  }
}

export const saveRule = defineCommand('learning.saveRule', async (ctx, input: z.input<typeof ruleInput>) => {
  if (!ctx.can('huvela.learning.configure')) refuse('learning_configure', 'no_access');
  const parsed = ruleInput.parse(input);
  await validateTarget(ctx, parsed.target, true);
  const version = parsed.audienceVersionId ?? (await defineAudience(ctx, { owner: 'learning', definition: parsed.audience! })).version;
  const values = { name: parsed.name, audienceVersionId: version, targetKind: parsed.target.kind, targetId: parsed.target.id,
    effectiveOn: parsed.effectiveOn, dueDays: parsed.dueDays ?? null, keepInSync: parsed.keepInSync };
  const scope = parsed.ruleId ? and(org(ctx, r), eq(r.id, parsed.ruleId)) : undefined;
  const [previous] = scope ? await ctx.tx.select().from(r).where(scope).for('update') : [];
  if (scope && !previous) absent('learning_rule');
  if (previous) ctx.expectVersion(previous.version);
  // Validate the pinned version even when the rule is scheduled for later.
  const on = dateOf(ctx);
  const initialized = values.effectiveOn <= on;
  if (!initialized) await snapshotAudience(ctx, { version: values.audienceVersionId, on: values.effectiveOn });
  const [row] = previous
    ? await ctx.tx.update(r).set({ ...values, initialized, version: previous.version + 1 }).where(scope).returning()
    : await ctx.tx.insert(r).values({ ...values, initialized, organizationId: ctx.organization.id }).returning();
  if (values.effectiveOn <= on) await reconcile(ctx, row!, values.effectiveOn);
  await recordAuditEvent(ctx, { action: 'learning.rule.saved', subject: { kind: ruleKind, id: row!.id }, changes: [{ table: r, id: row!.id, fields: [r.version] }] });
  return row!;
});

export const reconcileLearningRules = defineCommand('learning.reconcileRules', async (ctx, { on = dateOf(ctx) }: { on?: LocalDate }) => {
  if (ctx.actor.kind !== 'machine' && !ctx.can('huvela.learning.configure')) refuse('learning_configure', 'no_access');
  if (on > dateOf(ctx)) refuse('learning_reconcile_not_yet_due');
  const rules = await ctx.tx.select().from(r).where(and(org(ctx, r), lte(r.effectiveOn, on))).orderBy(r.id).for('update');
  for (const rule of rules) {
    if (!rule.initialized) {
      await reconcile(ctx, rule, rule.effectiveOn);
      await ctx.tx.update(r).set({ initialized: true }).where(and(org(ctx, r), eq(r.id, rule.id)));
      await recordAuditEvent(ctx, { action: 'learning.rule.initialized', subject: { kind: ruleKind, id: rule.id }, changes: [{ table: r, id: rule.id, fields: [r.initialized] }] });
    }
    if (rule.keepInSync && (rule.initialized || on !== rule.effectiveOn)) await reconcile(ctx, rule, on);
  }
  await auditDeliveryRun(ctx, 'learning.rules.reconciled');
});

async function readAssignments(ctx: OperationContext, capability: typeof learningSelf | typeof learningTeam | typeof learningView, filter?: { assignmentId?: Id; originRef?: Id }, selfOnly = false) {
  const rows = await readWithAccess(ctx, { capability, selfOnly, subjectKind: assignmentKind, tables: a,
    logAllClasses: true, subject: { person: a.personId, relationship: a.relationshipId, legalEntity: a.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(a), ...select }).from(a).where(and(org(ctx, a), where,
      activeOnly(ctx, { activity: deliveryActivity, person: a.personId, legalEntity: a.legalEntityId }),
      filter?.assignmentId ? eq(a.id, filter.assignmentId) : undefined, filter?.originRef ? eq(a.originRef, filter.originRef) : undefined,
    )).orderBy(a.dueOn, a.id),
  });
  const on = dateOf(ctx);
  const visiblePeople = rows.flatMap(row => row.personId ? [row.personId] : []);
  const names = !selfOnly && visiblePeople.length ? await people(ctx).displayNames(ctx, { personIds: visiblePeople, purpose: 'formal' }) : new Map<Id, string>();
  return Promise.all(rows.map(async ({ allowedBy, ...row }) => {
    const v = learningItemVersion;
    const [version] = row.targetId && row.targetKind === 'item'
      ? await ctx.tx.select({ definition: v.definition }).from(v)
          .where(and(org(ctx, v), eq(v.itemId, row.targetId))).orderBy(desc(v.number)).limit(1)
      : [];
    const discreet = version?.definition.discreet && allowedBy.rule !== 'self';
    const pathTitle = row.targetKind === 'path' && row.targetId ? await (await import('../paths/catalogue')).assignedPathTitle(ctx, row.id) : null;
    return { ...row, ...(discreet ? { targetId: null, reason: null } : {}), title: discreet ? null : pathTitle ?? version?.definition.title ?? null,
      personName: row.personId ? names.get(row.personId) : undefined, overdue: row.state === 'open' && !!row.dueOn && row.dueOn < on };
  }));
}

export const myLearning = defineQuery('learning.myLearning', async (ctx, input: { player?: boolean } = {}) => {
  if (input.player) {
    const { myPlayerEnrolments } = await import('../records/player');
    return myPlayerEnrolments(ctx, undefined);
  }
  return readAssignments(ctx, learningSelf, undefined, true);
});
export const teamLearning = defineQuery('learning.teamLearning', ctx => readAssignments(ctx, learningTeam));
export const assignmentStatus = defineQuery('learning.assignmentStatus', (ctx, input: { assignmentId?: Id; originRef?: Id; lens?: 'self' | 'team' }) =>
  readAssignments(ctx, input.lens === 'self' ? learningSelf : input.lens === 'team' ? learningTeam : learningView, input, input.lens === 'self'));

export const learningRules = defineQuery('learning.rules', async (ctx) => {
  if (!ctx.can('huvela.learning.configure')) refuse('learning_configure', 'no_access');
  return ctx.tx.select().from(r).where(org(ctx, r)).orderBy(r.name, r.id);
});

export const myLearningRelationships = defineQuery('learning.myRelationships', async (ctx) => {
  if (!ctx.can(learningRequestPermission)) refuse('learning_request', 'no_access');
  const personId = await linkedPersonOf(ctx);
  if (!personId) return [];
  const on = dateOf(ctx);
  return (await relationshipFacts(ctx, { personIds: [personId], on })).filter(row => row.start <= on && (!row.end || row.end >= on))
    .map(({ relationshipId: id, legalEntityId, start }) => ({ id, legalEntityId, start }));
});
