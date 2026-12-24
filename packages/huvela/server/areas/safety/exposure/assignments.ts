import { and, eq, getTableColumns, gt, isNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { readWithAccess } from '../../../kernel/access';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipKind, under18On } from '../../people';
import { planRevision } from './domain/exposure';
import { MANAGE, VIEW } from './model';
import { exposureRules } from './ports';
import { safetyTechnicalDocument } from '../programmes/schema';
import { safetyAssignment, safetyAssignmentSlot, safetyEnvironment, safetyExclusion, safetyGroup, safetyReview } from './schema';
import { activeAssignments, anchorsOf, assignmentTimeline, audit, groupOf, hazardKeys, manage, permission, publishedOn, required, revisionTimeline, rule, safetyRecordKind, tenant, versionOf, type Anchors } from './store';

export const exposureChanged = defineEventType('safety.exposure.changed.v1', z.object({ relationshipId: Id.schema, effectiveDate: LocalDate.schema, hazardSetChanged: z.boolean() }));

export async function writeAssignment(ctx: CommandContext, row: Anchors, input: { groupId: Id; groupVersionId: Id | null; date: LocalDate; activities?: string | null; reviewId?: Id; ruleId?: Id; ruleVersion?: number; expected?: boolean }) {
  const t = safetyAssignmentSlot;
  const where = and(tenant(ctx, t), eq(t.relationshipId, row.relationshipId), eq(t.groupId, input.groupId));
  await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, groupId: input.groupId, version: 0 }).onConflictDoNothing();
  const slot = required((await ctx.tx.select().from(t).where(where).for('update'))[0], 'assignment');
  if (input.expected) ctx.expectVersion(slot.version);
  const old = await assignmentTimeline.at(ctx, { subjectId: slot.id, date: input.date });
  const oldGroup = old.state === 'known' && old.value.groupVersionId ? await versionOf(ctx, old.value.groupVersionId) : null;
  let hazards: string[] = [];
  if (input.groupVersionId) {
    const group = await versionOf(ctx, input.groupVersionId);
    if (group.groupId !== input.groupId) rule('assignment_group_version');
    const owner = await groupOf(ctx, input.groupId);
    const site = await getEstablishment(ctx, { id: owner.establishmentId, on: input.date });
    if (site.legalEntityId !== row.legalEntityId) rule('assignment_legal_entity');
    const pack = exposureRules(await getLegalEntity(ctx, { id: row.legalEntityId }), input.date);
    if ((pack.prohibitsMinor(group.hazards.map(hazard => hazard.code)) || group.hazards.some(hazard => hazard.prohibitedForMinors))
      && await under18On(ctx, { relationshipId: row.relationshipId, date: input.date }) !== false) rule('minor_assignment_prohibited');
    const x = safetyExclusion;
    const exclusions = await ctx.tx.select({ id: x.id }).from(x).where(and(tenant(ctx, x), eq(x.relationshipId, row.relationshipId), eq(x.groupId, input.groupId), lte(x.from, input.date), or(isNull(x.to), gt(x.to, input.date))));
    if (exclusions.length) rule('assignment_excluded');
    hazards = hazardKeys(group.hazards);
  }
  else if (!oldGroup) rule('assignment_not_in_force');
  const value = { groupVersionId: input.groupVersionId, activities: input.activities?.trim() || null, reviewId: input.reviewId ?? null, ruleId: input.ruleId ?? null, ruleVersion: input.ruleVersion ?? null };
  const written = old.state === 'known' && old.from === input.date
    ? await assignmentTimeline.correct(ctx, { subjectId: slot.id, from: input.date, value, reason: 'Exposure decision revised' })
    : await assignmentTimeline.change(ctx, { subjectId: slot.id, from: input.date, value });
  const version = slot.version + 1;
  await ctx.tx.update(t).set({ version }).where(where);
  const hazardSetChanged = JSON.stringify(hazards) !== JSON.stringify(hazardKeys(oldGroup?.hazards ?? []));
  await publish(ctx, exposureChanged, { subject: { kind: relationshipKind, id: row.relationshipId }, legalEntityId: row.legalEntityId, data: { relationshipId: row.relationshipId, effectiveDate: input.date, hazardSetChanged } });
  return { id: slot.id, rowId: written.id, version };
}

export const confirmAssignment = defineCommand('safety.confirmAssignment', async (ctx, input: { relationshipId: Id; groupId: Id; date: LocalDate; activities?: string }) => {
  const row = await anchorsOf(ctx, input.relationshipId, input.date);
  await manage(ctx, row);
  const group = await groupOf(ctx, input.groupId, true);
  const groupVersionId = await publishedOn(ctx, group.id, input.date);
  if (!groupVersionId) rule('group_version_not_published');
  return writeAssignment(ctx, row, { ...input, groupVersionId, expected: true });
});

export const endAssignment = defineCommand('safety.endAssignment', async (ctx, input: { relationshipId: Id; groupId: Id; date: LocalDate }) => {
  const row = await anchorsOf(ctx, input.relationshipId, input.date);
  await manage(ctx, row);
  await groupOf(ctx, input.groupId, true);
  return writeAssignment(ctx, row, { ...input, groupVersionId: null, expected: true });
});

async function revision(ctx: OperationContext, input: { groupId: Id; groupVersionId: Id; date: LocalDate; exclusions?: Id[] }) {
  const next = await versionOf(ctx, input.groupVersionId);
  if (next.groupId !== input.groupId) rule('revision_group_mismatch');
  const from = await publishedOn(ctx, input.groupId, input.date);
  const previous = from ? await versionOf(ctx, from) : null;
  const assignments = await activeAssignments(ctx, input.date, { groupId: input.groupId });
  const plan = planRevision(from, assignments.map(({ slot, group }) => ({ relationshipId: slot.relationshipId, groupVersionId: group.id })), input.exclusions ?? [], hazardKeys(previous?.hazards ?? []), hazardKeys(next.hazards));
  return { next, from, assignments, plan };
}

export const previewGroupRevision = defineQuery('safety.previewGroupRevision', async (ctx, input: { groupId: Id; groupVersionId: Id; date: LocalDate; exclusions?: Id[] }) => {
  permission(ctx, MANAGE);
  const { plan, assignments } = await revision(ctx, input);
  const s = safetyAssignmentSlot;
  const allowed = await readWithAccess(ctx, {
    capability: MANAGE, subjectKind: safetyRecordKind, tables: s, subject: { person: s.personId, relationship: s.relationshipId, legalEntity: s.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ id: s.id, relationshipId: s.relationshipId, ...select }).from(s).where(and(tenant(ctx, s), eq(s.groupId, input.groupId), where)),
  });
  const visible = new Set(allowed.map(row => row.relationshipId));
  const scoped = assignments.filter(({ slot }) => visible.has(slot.relationshipId));
  return { ...plan, affected: plan.affected.filter(id => scoped.some(({ slot }) => slot.relationshipId === id)), excluded: plan.excluded.filter(id => visible.has(id)) };
});

export const publishGroupRevision = defineCommand('safety.publishGroupRevision', async (ctx, input: { groupId: Id; groupVersionId: Id; date: LocalDate; exclusions?: Id[]; riskChange?: boolean }) => {
  permission(ctx, MANAGE);
  const group = await groupOf(ctx, input.groupId, true);
  ctx.expectVersion(group.version);
  const { next, from, assignments, plan } = await revision(ctx, input);
  if (from === next.id) rule('revision_already_published');
  const source = required((await ctx.tx.select().from(safetyTechnicalDocument).where(and(tenant(ctx, safetyTechnicalDocument), eq(safetyTechnicalDocument.id, next.technicalDocumentId))))[0], 'technical_document');
  if (input.date < source.effectiveFrom) rule('revision_before_source');
  for (const id of next.environmentIds) {
    const [environment] = await ctx.tx.select().from(safetyEnvironment).where(and(tenant(ctx, safetyEnvironment), eq(safetyEnvironment.id, id)));
    if (!environment || environment.from > input.date || (environment.to && environment.to <= input.date)) rule('environment_not_in_force');
  }
  for (const { slot } of assignments) if (plan.affected.includes(slot.relationshipId) || plan.excluded.includes(slot.relationshipId)) await manage(ctx, slot);
  const value = { groupVersionId: next.id, riskChange: input.riskChange ?? null, affected: plan.affected, excluded: plan.excluded };
  const existing = await revisionTimeline.at(ctx, { subjectId: group.id, date: input.date });
  const written = existing.state === 'known' && existing.from === input.date
    ? await revisionTimeline.correct(ctx, { subjectId: group.id, from: input.date, value, reason: 'Group Revision replaced' })
    : await revisionTimeline.change(ctx, { subjectId: group.id, from: input.date, value });
  for (const { slot, fact } of assignments) if (plan.affected.includes(slot.relationshipId)) {
    await writeAssignment(ctx, slot, { groupId: group.id, groupVersionId: next.id, date: input.date, activities: fact.activities });
  }
  const version = group.version + 1;
  await ctx.tx.update(safetyGroup).set({ version }).where(and(tenant(ctx, safetyGroup), eq(safetyGroup.id, group.id)));
  return { id: written.id, version, ...plan };
});

export async function visibleFacts(ctx: OperationContext, input: { relationshipId: Id }, capability: typeof VIEW | 'huvela.safety.hazard_pay_view' = VIEW) {
  const s = safetyAssignmentSlot;
  const a = safetyAssignment;
  return readWithAccess(ctx, {
    capability, subjectKind: safetyRecordKind, tables: [s, a], subject: { person: s.personId, relationship: s.relationshipId, legalEntity: s.legalEntityId },
    fields: { groupId: ['employment'], from: ['employment'], to: ['employment'] },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(a), groupId: s.groupId, from: a.validFrom, to: a.validTo, ...select }).from(s)
      .innerJoin(a, and(eq(a.organizationId, s.organizationId), eq(a.subjectId, s.id)))
      .where(and(tenant(ctx, s), eq(s.relationshipId, input.relationshipId), isNull(a.supersededAt), where)).orderBy(a.validFrom, a.id),
  });
}

export async function isExcluded(ctx: OperationContext, relationshipId: Id, groupId: Id, date: LocalDate) {
  const t = safetyExclusion;
  const [row] = await ctx.tx.select({ id: t.id }).from(t).where(and(tenant(ctx, t), eq(t.relationshipId, relationshipId), eq(t.groupId, groupId), lte(t.from, date), or(isNull(t.to), gt(t.to, date)))).limit(1);
  return !!row;
}

export const recordExclusion = defineCommand('safety.recordExclusion', async (ctx, input: { relationshipId: Id; groupId: Id; from: LocalDate; to?: LocalDate | null; basis: 'occupational_health_instruction' | 'other' }) => {
  const row = await anchorsOf(ctx, input.relationshipId, input.from);
  await manage(ctx, row);
  const group = await groupOf(ctx, input.groupId, true);
  const site = await getEstablishment(ctx, { id: group.establishmentId, on: input.from });
  if (site.legalEntityId !== row.legalEntityId || (input.to && input.to <= input.from)) rule('invalid_exclusion', 'invalid_input');
  const [exclusion] = await ctx.tx.insert(safetyExclusion).values({ organizationId: ctx.organization.id, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, groupId: group.id, from: input.from, to: input.to ?? null, basis: input.basis }).returning();
  const [review] = await ctx.tx.insert(safetyReview).values({ organizationId: ctx.organization.id, relationshipId: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, trigger: 'exclusion', triggerId: exclusion!.id, effectiveOn: input.from, dueOn: input.from, state: 'open', current: [], proposals: [], hazardDifference: { added: [], removed: [] } }).returning();
  await audit(ctx, 'exclusion.recorded', exclusion!.id, row);
  await publish(ctx, exposureChanged, { subject: { kind: relationshipKind, id: row.relationshipId }, legalEntityId: row.legalEntityId, data: { relationshipId: row.relationshipId, effectiveDate: input.from, hazardSetChanged: true } });
  return { exclusionId: exclusion!.id, reviewId: review!.id };
});
