import { and, eq, getTableColumns, gt, isNull, lte, or } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { authorize, readWithAccess } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { defineTimeline } from '../../../kernel/timeline';
import type { LocalDate } from '../../../kernel/time';
import { factsMany, relationshipKind } from '../../people';
import { MANAGE } from './model';
import { safetyAssignment, safetyAssignmentSlot, safetyEstablishmentProfile, safetyExclusion, safetyGroup, safetyGroupRevision, safetyGroupVersion, safetyReview } from './schema';

export const safetyRecordKind = defineSubjectKind('safety_record');
export const revisionTimeline = defineTimeline({ name: 'safety.group_revision', table: safetyGroupRevision, subject: safetyRecordKind });
export const profileTimeline = defineTimeline({ name: 'safety.establishment_profile', table: safetyEstablishmentProfile, subject: safetyRecordKind });
export const assignmentTimeline = defineTimeline({
  name: 'safety.exposure_assignment', table: safetyAssignment, subject: safetyRecordKind,
  async anchors(ctx, id) {
    const [slot] = await ctx.tx.select().from(safetyAssignmentSlot).where(and(tenant(ctx, safetyAssignmentSlot), eq(safetyAssignmentSlot.id, id)));
    return slot ? { personId: slot.personId, employmentRelationshipId: slot.relationshipId, legalEntityId: slot.legalEntityId } : {};
  },
});

export const tenant = (ctx: OperationContext, table: { organizationId: AnyPgColumn }) => eq(table.organizationId, ctx.organization.id);

export function rule(key: string, code: 'invalid_input' | 'domain_rule_violated' | 'not_found' | 'no_permission' | 'no_access' | 'version_conflict' = 'domain_rule_violated'): never {
  throw new HuvelaError(code, { details: { rule: key } });
}

export const required = <T>(value: T | undefined | null, key: string): T => value ?? rule(key, 'not_found');
export function permission(ctx: OperationContext, capability: Parameters<OperationContext['can']>[0]) {
  if (ctx.actor.kind !== 'machine' && !ctx.can(capability)) rule('safety_permission', 'no_permission');
}

export function actor(ctx: OperationContext) {
  return ctx.actor.kind === 'machine' ? ctx.actor.principalId : ctx.actor.userId;
}

export interface Anchors { relationshipId: Id; personId: Id; legalEntityId: Id }

export async function anchorsOf(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  return required((await factsMany(ctx, { relationshipIds: [relationshipId], date, groups: ['work_setting', 'assignment'] })).get(relationshipId), 'employment_relationship');
}

export async function manage(ctx: OperationContext, row: Anchors) {
  permission(ctx, MANAGE);
  if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability: MANAGE, subject: row, classes: ['employment'] });
}

export async function audit(ctx: CommandContext, action: string, id: Id, row?: Anchors, changes: readonly AuditChange[] = []) {
  await recordAuditEvent(ctx, {
    action: `safety.${action}`,
    changes,
    subject: row ? { kind: relationshipKind, id: row.relationshipId, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId } : { kind: safetyRecordKind, id },
  });
}

export async function groupOf(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(safetyGroup).where(and(tenant(ctx, safetyGroup), eq(safetyGroup.id, id)));
  return required((await (lock ? query.for('update') : query))[0], 'exposure_group');
}

export async function versionOf(ctx: OperationContext, id: Id) {
  return required((await ctx.tx.select().from(safetyGroupVersion).where(and(tenant(ctx, safetyGroupVersion), eq(safetyGroupVersion.id, id))))[0], 'exposure_group_version');
}

export async function publishedOn(ctx: OperationContext, groupId: Id, date: LocalDate) {
  const row = await revisionTimeline.at(ctx, { subjectId: groupId, date });
  return row.state === 'known' ? row.value.groupVersionId : null;
}

export const hazardKeys = (hazards: readonly { category: string | null; code: string }[]) => [...new Set(hazards.map(hazard => `${hazard.category ?? ''}:${hazard.code}`))].sort();

export async function activeAssignments(ctx: OperationContext, date: LocalDate, filter: { relationshipId?: Id; groupId?: Id }) {
  const s = safetyAssignmentSlot;
  const a = safetyAssignment;
  const rows = await ctx.tx.select({ slot: getTableColumns(s), fact: getTableColumns(a), group: getTableColumns(safetyGroupVersion) })
    .from(s).innerJoin(a, and(eq(a.organizationId, s.organizationId), eq(a.subjectId, s.id)))
    .innerJoin(safetyGroupVersion, and(eq(safetyGroupVersion.organizationId, a.organizationId), eq(safetyGroupVersion.id, a.groupVersionId)))
    .where(and(tenant(ctx, s), isNull(a.supersededAt), lte(a.validFrom, date), or(isNull(a.validTo), gt(a.validTo, date)),
      filter.relationshipId ? eq(s.relationshipId, filter.relationshipId) : undefined, filter.groupId ? eq(s.groupId, filter.groupId) : undefined));
  const exclusions = await ctx.tx.select().from(safetyExclusion).where(and(tenant(ctx, safetyExclusion), lte(safetyExclusion.from, date), or(isNull(safetyExclusion.to), gt(safetyExclusion.to, date)),
    filter.relationshipId ? eq(safetyExclusion.relationshipId, filter.relationshipId) : undefined, filter.groupId ? eq(safetyExclusion.groupId, filter.groupId) : undefined));
  return rows.filter(row => !exclusions.some(x => x.relationshipId === row.slot.relationshipId && x.groupId === row.slot.groupId));
}

export async function readReviews(ctx: OperationContext, capability: typeof MANAGE | 'huvela.safety.view', relationshipId?: Id) {
  const t = safetyReview;
  return readWithAccess(ctx, {
    capability, subjectKind: safetyRecordKind, subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId }, tables: t,
    fields: { directoryPersonId: ['directory'], triggerId: ['employment'], effectiveOn: ['employment'], dueOn: ['employment'], state: ['employment'], trigger: ['employment'] },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(t), directoryPersonId: t.personId, ...select }).from(t)
      .where(and(tenant(ctx, t), where, relationshipId ? eq(t.relationshipId, relationshipId) : undefined)).orderBy(t.effectiveOn, t.id).limit(200),
  });
}
