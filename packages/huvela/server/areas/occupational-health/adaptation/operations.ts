import { and, asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { accessContext, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { DETERMINE, type Subject, VIEW, mayRead, readingDay, refuse, requirePermission, subjectOf, tenant, writeAccess } from '../exams/store';
import { accommodation, adaptationPlan, adaptationReview, workRestriction, type measureStates, type measureTypes, type planOrigins, type restrictionTypes } from './schema';

export const MANAGE_ADAPTATION = 'huvela.occupational_health.adaptation_manage';
export const TEAM = 'huvela.team.use';
export const SELF = 'huvela.self.use';
export const restrictionKind = defineSubjectKind('occupational_work_restriction');
export const planKind = defineSubjectKind('occupational_adaptation_plan');
export const measureKind = defineSubjectKind('occupational_accommodation');
export const reviewKind = defineSubjectKind('occupational_adaptation_review');
export const returnKind = defineSubjectKind('occupational_expected_return');

export async function adaptationAudit(ctx: CommandContext, kind: typeof planKind, action: string, row: Subject & { id: Id }) {
  await recordAuditEvent(ctx, { action: `occupational-health.${action}`, subject: { kind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId } });
}

export async function anchors(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<Subject> {
  const subject = await subjectOf(ctx, relationshipId, date);
  if (!subject) refuse('employment_relationship', 'not_found');
  return { relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId };
}

const typesWithValue = new Set(['lifting_limit', 'reduced_hours', 'posture', 'other']);
type Restriction = typeof workRestriction.$inferSelect;
type SaveRestriction = {
  restrictionId?: Id; relationshipId: Id; from: LocalDate; until?: LocalDate | null; reviewOn?: LocalDate | null;
  type: typeof restrictionTypes[number]; value?: string | null; permanent?: boolean;
  activityIds?: readonly Id[]; hazardCodes?: readonly string[]; determinationId?: Id;
};

function functionalValue(input: SaveRestriction): string | null {
  const value = input.value?.trim() || null;
  if (typesWithValue.has(input.type) !== (value !== null)) refuse('restriction_value', 'invalid_input');
  if (input.type === 'lifting_limit' || input.type === 'reduced_hours') {
    if (!value || !/^\d{1,4}(?:\.\d{1,3})?$/.test(value) || Number(value) <= 0
      || (input.type === 'reduced_hours' && (!/^\d+$/.test(value) || Number(value) > 86400))) refuse('restriction_quantity', 'invalid_input');
  }
  else if (input.type === 'posture' && !['alternate', 'seated', 'standing'].includes(value ?? '')) {
    refuse('restriction_posture', 'invalid_input');
  }
  else if (value && (value.length > 160 || /[\r\n]/.test(value))) {
    refuse('one_functional_sentence_required', 'invalid_input');
  }
  return value;
}

async function restrictionOf(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(workRestriction).where(and(tenant(ctx, workRestriction), eq(workRestriction.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) refuse('work_restriction', 'not_found');
  return row;
}

export const saveRestriction = defineCommand('occupational-health.saveRestriction', async (ctx, input: SaveRestriction) => {
  requirePermission(ctx, DETERMINE);
  const subject = await anchors(ctx, input.relationshipId, input.from);
  await writeAccess(ctx, DETERMINE, subject);
  if ((input.until && input.until <= input.from) || (input.reviewOn && input.reviewOn < input.from) || (input.permanent && input.until)) refuse('restriction_dates', 'invalid_input');
  const values = {
    ...subject, type: input.type, value: functionalValue(input), activityIds: [...new Set(input.activityIds)], hazardCodes: [...new Set(input.hazardCodes)],
    from: input.from, until: input.until ?? null, reviewOn: input.reviewOn ?? null, permanent: input.permanent ?? false,
    issuedBy: ctx.actor.kind === 'machine' ? ctx.actor.principalId : ctx.actor.userId, determinationId: input.determinationId ?? null,
  };
  let row: Restriction | undefined;
  if (input.restrictionId) {
    const old = await restrictionOf(ctx, input.restrictionId, true);
    if (old.relationshipId !== subject.relationshipId) refuse('work_restriction', 'not_found');
    ctx.expectVersion(old.version);
    [row] = await ctx.tx.update(workRestriction).set({ ...values, version: old.version + 1 }).where(and(tenant(ctx, workRestriction), eq(workRestriction.id, old.id))).returning();
  }
  else {
    [row] = await ctx.tx.insert(workRestriction).values({ ...values, organizationId: ctx.organization.id }).returning();
  }
  await adaptationAudit(ctx, restrictionKind, 'restriction.saved', row!);
  return { id: row!.id, version: row!.version };
});

export const endRestriction = defineCommand('occupational-health.endRestriction', async (ctx, input: { restrictionId: Id; on: LocalDate }) => {
  requirePermission(ctx, DETERMINE);
  const row = await restrictionOf(ctx, input.restrictionId, true);
  await writeAccess(ctx, DETERMINE, row);
  ctx.expectVersion(row.version);
  if (input.on <= row.from || (row.until && input.on > row.until)) refuse('restriction_dates', 'invalid_input');
  await ctx.tx.update(workRestriction).set({ until: input.on, version: row.version + 1 }).where(and(tenant(ctx, workRestriction), eq(workRestriction.id, row.id)));
  await adaptationAudit(ctx, restrictionKind, 'restriction.ended', row);
  return { id: row.id, version: row.version + 1 };
});

type OpenPlan = { relationshipId: Id; from: LocalDate; origin: typeof planOrigins[number]; absenceId?: Id; followUpOn?: LocalDate; restrictionIds?: readonly Id[] };
export async function insertPlan(ctx: CommandContext, subject: Subject, input: OpenPlan, workerStatement?: string) {
  if (input.followUpOn && input.followUpOn < input.from) refuse('plan_follow_up', 'invalid_input');
  const restrictionIds = [...new Set(input.restrictionIds)];
  for (const id of restrictionIds) {
    if ((await restrictionOf(ctx, id)).relationshipId !== subject.relationshipId) refuse('work_restriction', 'not_found');
  }
  const [row] = await ctx.tx.insert(adaptationPlan).values({ ...subject, organizationId: ctx.organization.id, from: input.from, origin: input.origin, state: 'open', absenceId: input.absenceId, restrictionIds, followUpOn: input.followUpOn, workerStatement }).returning();
  await adaptationAudit(ctx, planKind, 'plan.opened', row!);
  return { id: row!.id, version: row!.version };
}

export const openPlan = defineCommand('occupational-health.openPlan', async (ctx, input: OpenPlan) => {
  requirePermission(ctx, MANAGE_ADAPTATION);
  const subject = await anchors(ctx, input.relationshipId, input.from);
  await writeAccess(ctx, MANAGE_ADAPTATION, subject);
  return insertPlan(ctx, subject, input);
});

async function planOf(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(adaptationPlan).where(and(tenant(ctx, adaptationPlan), eq(adaptationPlan.id, id))).for('update');
  if (!row) refuse('adaptation_plan', 'not_found');
  return row;
}

async function selfAccess(ctx: OperationContext, subject: Subject) {
  if (!await mayRead(ctx, subject, SELF)) refuse('own_adaptation_required', 'not_found');
}

const statementOf = (value: string) => {
  const statement = value.trim();
  if (!statement || statement.length > 2000) refuse('worker_statement_required', 'invalid_input');
  return statement;
};

export const requestAccommodation = defineCommand('occupational-health.requestAccommodation', async (ctx, input: { relationshipId: Id; statement: string }) => {
  const from = readingDay(ctx);
  const subject = await anchors(ctx, input.relationshipId, from);
  await selfAccess(ctx, subject);
  return insertPlan(ctx, subject, { relationshipId: input.relationshipId, from, origin: 'worker_request' }, statementOf(input.statement));
});

export const saveAccommodation = defineCommand('occupational-health.saveAccommodation', async (ctx, input: {
  planId: Id; accommodationId?: Id; type: typeof measureTypes[number]; state?: typeof measureStates[number]; ownerPersonId: Id;
  dueOn: LocalDate; evidenceId?: Id; movementId?: Id; checkOn?: LocalDate;
}) => {
  requirePermission(ctx, MANAGE_ADAPTATION);
  const plan = await planOf(ctx, input.planId);
  await writeAccess(ctx, MANAGE_ADAPTATION, plan);
  if (plan.state === 'closed') refuse('plan_closed');
  if (input.dueOn < plan.from || (input.checkOn && input.checkOn < input.dueOn)) refuse('accommodation_dates', 'invalid_input');
  const values = {
    relationshipId: plan.relationshipId, personId: plan.personId, legalEntityId: plan.legalEntityId, planId: plan.id,
    ownerPersonId: input.ownerPersonId, type: input.type, dueOn: input.dueOn,
    evidenceId: input.evidenceId ?? null, movementId: input.movementId ?? null, checkOn: input.checkOn ?? null,
  };
  let row: typeof accommodation.$inferSelect | undefined;
  if (input.accommodationId) {
    const where = and(tenant(ctx, accommodation), eq(accommodation.planId, plan.id), eq(accommodation.id, input.accommodationId));
    const [old] = await ctx.tx.select().from(accommodation).where(where).for('update');
    if (!old) refuse('accommodation', 'not_found');
    ctx.expectVersion(old.version);
    [row] = await ctx.tx.update(accommodation).set({ ...values, state: input.state ?? old.state, version: old.version + 1 }).where(where).returning();
  }
  else {
    [row] = await ctx.tx.insert(accommodation).values({ ...values, state: input.state ?? 'proposed', organizationId: ctx.organization.id }).returning();
  }
  await adaptationAudit(ctx, measureKind, 'accommodation.saved', row!);
  return { id: row!.id, version: row!.version };
});

export const advancePlan = defineCommand('occupational-health.advancePlan', async (ctx, input: { planId: Id; state: 'agreed' | 'monitoring'; compatibleWork?: boolean }) => {
  const row = await planOf(ctx, input.planId);
  await writeAccess(ctx, MANAGE_ADAPTATION, row);
  ctx.expectVersion(row.version);
  if ((input.state === 'agreed' && row.state !== 'open') || (input.state === 'monitoring' && row.state !== 'agreed')) refuse('invalid_plan_transition');
  await ctx.tx.update(adaptationPlan).set({ state: input.state, compatibleWork: input.compatibleWork ?? row.compatibleWork, version: row.version + 1 }).where(and(tenant(ctx, adaptationPlan), eq(adaptationPlan.id, row.id)));
  await adaptationAudit(ctx, planKind, 'plan.advanced', row);
  return { id: row.id, version: row.version + 1 };
});

export const acknowledgePlan = defineCommand('occupational-health.acknowledgePlan', async (ctx, input: { planId: Id }) => {
  const row = await planOf(ctx, input.planId);
  await selfAccess(ctx, row);
  ctx.expectVersion(row.version);
  if (row.state !== 'agreed' && row.state !== 'monitoring') refuse('plan_not_agreed');
  await ctx.tx.update(adaptationPlan).set({ acknowledged: true, version: row.version + 1 }).where(and(tenant(ctx, adaptationPlan), eq(adaptationPlan.id, row.id)));
  await adaptationAudit(ctx, planKind, 'plan.acknowledged', row);
  return { id: row.id, version: row.version + 1 };
});

export const closePlan = defineCommand('occupational-health.closePlan', async (ctx, input: { planId: Id; reason: NonNullable<typeof adaptationPlan.$inferSelect['closingReason']> }) => {
  const row = await planOf(ctx, input.planId);
  await writeAccess(ctx, MANAGE_ADAPTATION, row);
  ctx.expectVersion(row.version);
  if (row.state === 'closed') refuse('plan_closed');
  await ctx.tx.update(adaptationPlan).set({ state: 'closed', closingReason: input.reason, version: row.version + 1 }).where(and(tenant(ctx, adaptationPlan), eq(adaptationPlan.id, row.id)));
  await adaptationAudit(ctx, planKind, 'plan.closed', row);
  return { id: row.id, version: row.version + 1 };
});

export const requestReview = defineCommand('occupational-health.requestReview', async (ctx, input: { restrictionId?: Id; accommodationId?: Id; statement: string }) => {
  if (!!input.restrictionId === !!input.accommodationId) refuse('one_review_subject_required', 'invalid_input');
  const target = input.restrictionId
    ? await restrictionOf(ctx, input.restrictionId)
    : (await ctx.tx.select().from(accommodation)
        .where(and(tenant(ctx, accommodation), eq(accommodation.id, input.accommodationId!))))[0];
  if (!target) refuse('review_subject', 'not_found');
  await selfAccess(ctx, target);
  if ('state' in target && target.state !== 'declined') refuse('accommodation_not_declined');
  const [row] = await ctx.tx.insert(adaptationReview).values({
    organizationId: ctx.organization.id, personId: target.personId, relationshipId: target.relationshipId, legalEntityId: target.legalEntityId,
    restrictionId: input.restrictionId, accommodationId: input.accommodationId, statement: statementOf(input.statement), requestedOn: readingDay(ctx),
  }).returning();
  await adaptationAudit(ctx, reviewKind, 'review.requested', row!);
  return { id: row!.id, version: row!.version };
});

export const answerReview = defineCommand('occupational-health.answerReview', async (ctx, input: { reviewId: Id; answer: NonNullable<typeof adaptationReview.$inferSelect['answer']> }) => {
  const where = and(tenant(ctx, adaptationReview), eq(adaptationReview.id, input.reviewId));
  const [row] = await ctx.tx.select().from(adaptationReview).where(where).for('update');
  if (!row) refuse('adaptation_review', 'not_found');
  await writeAccess(ctx, row.restrictionId ? DETERMINE : MANAGE_ADAPTATION, row);
  ctx.expectVersion(row.version);
  if (row.answer) refuse('review_already_answered');
  if (input.answer === 'exam_requested' && !row.restrictionId) refuse('review_exam_not_applicable');
  await ctx.tx.update(adaptationReview).set({ answer: input.answer, answeredOn: readingDay(ctx), version: row.version + 1 }).where(where);
  await adaptationAudit(ctx, reviewKind, 'review.answered', row);
  return { id: row.id, version: row.version + 1 };
});

type ReadScope = 'health' | 'team' | 'self';
const readCapability = (scope: ReadScope | undefined) => scope === 'team' ? TEAM : scope === 'self' ? SELF : VIEW;
const inForce = (date: LocalDate) => and(sql`${workRestriction.from} <= ${date}`, sql`(${workRestriction.until} is null or ${workRestriction.until} > ${date})`);

export const restrictionsAt = defineQuery('occupational-health.restrictionsAt', async (ctx, input: { relationshipId: Id; date: LocalDate; scope?: ReadScope }) => {
  const capability = readCapability(input.scope);
  const rows = await readWithAccess(ctx, {
    capability, tables: workRestriction, subjectKind: relationshipKind, selfOnly: capability === SELF,
    subject: { person: workRestriction.personId, relationship: workRestriction.relationshipId, legalEntity: workRestriction.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(workRestriction), ...select }).from(workRestriction)
      .where(and(where, tenant(ctx, workRestriction), eq(workRestriction.relationshipId, input.relationshipId), inForce(input.date))).orderBy(asc(workRestriction.from), asc(workRestriction.id)),
  });
  return rows.flatMap(row => row.type && row.from
    ? [{
        id: row.id, type: row.type, statement: { key: `huvela.occupational_health.adaptation.restrictions.${row.type}`, value: row.value ?? null },
        from: row.from, until: row.until ?? null, reviewOn: row.reviewOn ?? null, reviewOverdue: !!row.reviewOn && row.reviewOn < input.date,
        activityIds: row.activityIds ?? [], permanent: row.permanent ?? false,
      }]
    : []);
});

export const adaptationPlans = defineQuery('occupational-health.adaptationPlans', async (ctx, input: { relationshipId: Id; scope?: ReadScope }) => {
  const capability = input.scope === 'self' ? SELF : MANAGE_ADAPTATION;
  const rows = input.scope === 'team'
    ? []
    : await readWithAccess(ctx, {
        capability, tables: adaptationPlan, subjectKind: relationshipKind, selfOnly: capability === SELF,
        subject: { person: adaptationPlan.personId, relationship: adaptationPlan.relationshipId, legalEntity: adaptationPlan.legalEntityId },
        query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(adaptationPlan), ...select }).from(adaptationPlan)
          .where(and(where, tenant(ctx, adaptationPlan), eq(adaptationPlan.relationshipId, input.relationshipId))).orderBy(asc(adaptationPlan.from), asc(adaptationPlan.id)),
      });
  const visiblePlans = rows.filter(row => row.state);
  if (!visiblePlans.length) return [];
  const measures = await readWithAccess(ctx, {
    capability, tables: accommodation, subjectKind: relationshipKind, selfOnly: capability === SELF,
    subject: { person: accommodation.personId, relationship: accommodation.relationshipId, legalEntity: accommodation.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(accommodation), ...select }).from(accommodation)
      .where(and(where, tenant(ctx, accommodation), inArray(accommodation.planId, visiblePlans.map(row => row.id)))).orderBy(asc(accommodation.dueOn), asc(accommodation.id)),
  });
  return visiblePlans.map(({ organizationId: _, personId: _person, legalEntityId: _entity, ...row }) => ({
    ...row, accommodations: measures.filter(measure => measure.planId === row.id && measure.type)
      .map(({ organizationId: _org, personId: _worker, legalEntityId: _legalEntity, ...measure }) => measure),
  }));
});

export const adaptationPlanDetail = defineQuery('occupational-health.adaptationPlanDetail', async (ctx, input: { planId: Id }) => {
  requirePermission(ctx, MANAGE_ADAPTATION);
  const row = await planOf(ctx, input.planId);
  const plan = (await adaptationPlans(ctx, { relationshipId: row.relationshipId })).find(item => item.id === row.id);
  if (!plan) refuse('adaptation_plan', 'not_found');
  return plan;
});

export async function restrictionRows(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  return ctx.tx.select().from(workRestriction).where(and(tenant(ctx, workRestriction), eq(workRestriction.relationshipId, relationshipId), inForce(date)));
}

export const teamMeasures = defineQuery('occupational-health.teamMeasures', async (ctx, input: { relationshipId: Id }) => {
  const owner = (await accessContext(ctx)).personId;
  if (!owner) return [];
  const rows = await readWithAccess(ctx, {
    capability: TEAM, tables: accommodation, subjectKind: relationshipKind,
    subject: { person: accommodation.personId, relationship: accommodation.relationshipId, legalEntity: accommodation.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(accommodation), ...select }).from(accommodation)
      .where(and(where, tenant(ctx, accommodation), eq(accommodation.relationshipId, input.relationshipId), eq(accommodation.ownerPersonId, owner))).orderBy(asc(accommodation.dueOn), asc(accommodation.id)),
  });
  return rows.flatMap(row => row.type && row.state && row.dueOn ? [{ id: row.id, type: row.type, state: row.state, dueOn: row.dueOn }] : []);
});
