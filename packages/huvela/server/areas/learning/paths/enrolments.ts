import { and, eq, getTableColumns, inArray, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { absent, learningView, refuse } from '../catalogue/access';
import { learningItemVersion } from '../catalogue/schema';
import { countsFor, holdingEvidence } from '../certifications/holdings';
import { policiesOn } from '../certifications/policies';
import { auditDeliveryRun, closeAssignment, dateOf, learningSelf, learningTeam, openAssignment, org } from '../delivery/assignments';
import { deliveryActivity } from '../delivery/privacy';
import { learningAssignment as a, learningEnrolment } from '../delivery/schema';
import { learningTrainingRecord } from '../records/schema';
import { publishedPath } from './catalogue';
import { evaluatePath } from './domain/progress';
import { pathsActivity } from './privacy';
import { learningPathEnrolment as e, learningPathVersion as v } from './schema';

export const pathEnrolmentKind = defineSubjectKind('learning_path_enrolment');
type Assignment = typeof a.$inferSelect;
type Enrolment = typeof e.$inferSelect;

async function progress(ctx: OperationContext, enrolment: Pick<Enrolment, 'personId' | 'relationshipId' | 'legalEntityId'>, version: typeof v.$inferSelect, assignment: Assignment) {
  const r = learningTrainingRecord;
  const revised = alias(r, 'revised_path_record');
  const i = learningItemVersion;
  const on = dateOf(ctx);
  const records = await ctx.tx.select({ itemId: i.itemId }).from(r)
    .innerJoin(i, and(org(ctx, i), eq(i.id, r.itemVersionId)))
    .leftJoin(revised, and(org(ctx, revised), eq(revised.supersedesId, r.id)))
    .where(and(org(ctx, r), eq(r.personId, enrolment.personId), lte(r.completedOn, on), isNull(revised.id),
      activeOnly(ctx, { activity: 'learning.training_records', person: r.personId, legalEntity: r.legalEntityId }),
      sql`${r.snapshot}->>'outcome' in ('completed', 'passed')`));
  const completed = new Set(records.map(row => row.itemId));
  const current = new Set((await holdingEvidence(ctx, [enrolment.personId], on))
    .filter(row => countsFor(row, enrolment) && row.state === 'active' && (!row.until || row.until >= on))
    .map(row => row.certificationId));
  const evaluated = evaluatePath(version.definition, ({ target }) => target.kind === 'item' ? completed.has(target.id) : current.has(target.id));
  const itemIds = version.definition.steps.filter(step => step.target.kind === 'item').map(step => step.target.id);
  const started = evaluated.started || (itemIds.length > 0 && (await ctx.tx.select({ id: learningEnrolment.id }).from(learningEnrolment)
    .innerJoin(i, and(org(ctx, i), eq(i.id, learningEnrolment.itemVersionId)))
    .where(and(org(ctx, learningEnrolment), inArray(i.itemId, itemIds), eq(learningEnrolment.relationshipId, enrolment.relationshipId),
      eq(learningEnrolment.state, 'in_progress'))).limit(1)).length > 0);
  const withdrawn = assignment.state === 'withdrawn' || assignment.state === 'lapsed';
  return { ...evaluated, state: withdrawn
    ? 'withdrawn' as const
    : evaluated.complete
      ? 'completed' as const
      : started ? 'in_progress' as const : 'enrolled' as const };
}

async function reconcile(ctx: CommandContext, assignment: Assignment, enrolment: Enrolment, version: typeof v.$inferSelect) {
  const view = await progress(ctx, enrolment, version, assignment);
  const prior = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.origin, 'path'), eq(a.originRef, assignment.id), eq(a.state, 'open'))).for('update');
  for (const row of prior) {
    if (view.steps.some(step => step.target.kind === row.targetKind && step.target.id === row.targetId && step.state === 'satisfied')) {
      await closeAssignment(ctx, row, 'fulfilled');
    }
  }
  if (view.complete && assignment.state === 'open') return closeAssignment(ctx, assignment, 'fulfilled');
  if (assignment.state === 'open') {
    for (const step of view.steps) {
      if (step.state !== 'available') continue;
      await openAssignment(ctx, { relationshipId: assignment.relationshipId, target: step.target, origin: 'path', originRef: assignment.id,
        dueOn: assignment.dueOn ?? undefined }, assignment, assignment.assignedOn);
    }
  }
  return assignment;
}

export async function enrolPath(ctx: CommandContext, assignment: Assignment) {
  const version = await publishedPath(ctx, assignment.targetId);
  const { id, personId, relationshipId, legalEntityId } = assignment;
  const [enrolment] = await ctx.tx.insert(e).values({ organizationId: ctx.organization.id, assignmentId: id, pathVersionId: version.id,
    personId, relationshipId, legalEntityId }).returning();
  if (!enrolment) refuse('learning_path_enrolment_changed');
  await recordAuditEvent(ctx, { action: 'learning.path.enrolled', subject: { ...enrolment, kind: pathEnrolmentKind },
    changes: [{ table: e, id: enrolment.id, fields: [e.assignmentId, e.pathVersionId] }] });
  return reconcile(ctx, assignment, enrolment, version);
}

export async function withdrawPathSteps(ctx: CommandContext, assignmentId: Id, state: 'withdrawn' | 'lapsed') {
  const rows = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.origin, 'path'), eq(a.originRef, assignmentId), eq(a.state, 'open'))).for('update');
  for (const row of rows) await closeAssignment(ctx, row, state);
}

export const reconcilePaths = defineCommand('learning.reconcilePaths', async (ctx, { relationshipId }: { relationshipId: Id }) => {
  if (ctx.actor.kind !== 'machine') refuse('learning_path_reconcile', 'no_access');
  const [fact] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: dateOf(ctx) });
  if (fact) {
    const parents = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.personId, fact.personId), eq(a.targetKind, 'path'), eq(a.state, 'open'))).orderBy(a.id).for('update');
    for (const parent of parents) {
      const [row] = await ctx.tx.select({ enrolment: e, version: v }).from(e).innerJoin(v, and(org(ctx, v), eq(v.id, e.pathVersionId)))
        .where(and(org(ctx, e), eq(e.assignmentId, parent.id)));
      if (row) await reconcile(ctx, parent, row.enrolment, row.version);
    }
  }
  await auditDeliveryRun(ctx, 'learning.paths.reconciled');
});

export const pathProgress = defineQuery('learning.pathProgress', async (ctx, input: { assignmentId: Id; lens?: 'self' | 'team' | 'staff' }) => {
  const capability = input.lens === 'team' ? learningTeam : input.lens === 'self' || !ctx.can(learningView) ? learningSelf : learningView;
  const [reached] = await readWithAccess(ctx, { capability, subjectKind: pathEnrolmentKind, tables: e, logAllClasses: true,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(e), ...select }).from(e).where(and(org(ctx, e), where,
      eq(e.assignmentId, input.assignmentId), activeOnly(ctx, { activity: pathsActivity, person: e.personId, legalEntity: e.legalEntityId }),
      activeOnly(ctx, { activity: deliveryActivity, person: e.personId, legalEntity: e.legalEntityId }))),
  });
  if (!reached?.pathVersionId || reached.accessHidden.length) return absent('learning_path_enrolment');
  const [assignment] = await ctx.tx.select().from(a).where(and(org(ctx, a), eq(a.id, input.assignmentId)));
  const [version] = await ctx.tx.select().from(v).where(and(org(ctx, v), eq(v.id, reached.pathVersionId)));
  if (!assignment || !version) return absent('learning_path_enrolment');
  const view = await progress(ctx, assignment, version, assignment);
  const catalogue = await ctx.tx.selectDistinctOn([learningItemVersion.itemId], { id: learningItemVersion.itemId, definition: learningItemVersion.definition })
    .from(learningItemVersion).where(and(org(ctx, learningItemVersion), inArray(learningItemVersion.itemId, view.steps.filter(step => step.target.kind === 'item').map(step => step.target.id))))
    .orderBy(learningItemVersion.itemId, sql`${learningItemVersion.number} desc`);
  const certificationTitles = new Map([...(await policiesOn(ctx, dateOf(ctx))).values()].map(({ id, policy }) => [id, policy.title] as const));
  return { versionId: version.id, title: version.definition.title, order: version.definition.order, state: view.state,
    steps: view.steps.map((step) => {
      const definition = catalogue.find(item => item.id === step.target.id)?.definition;
      const hidden = step.target.kind === 'item' && definition?.discreet && reached.allowedBy.rule !== 'self';
      const title = step.target.kind === 'certification' ? certificationTitles.get(step.target.id) ?? null : hidden ? null : definition?.title ?? null;
      return { ...step, target: hidden ? null : step.target, title, overdue: view.state !== 'withdrawn' && step.state === 'available' && !!assignment.dueOn && assignment.dueOn < dateOf(ctx) };
    }) };
});
