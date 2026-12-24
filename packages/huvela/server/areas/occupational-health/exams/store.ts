import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { authorize, readWithAccess } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { capability, packFor, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { TimeZone, today } from '../../../kernel/time';
import { factsMany, relationshipsOf, relationshipKind } from '../../people';
import { type ExamRules, examRules } from './ports';
import { exam } from './schema';

export const VIEW = 'huvela.occupational_health.view';
export const MANAGE = 'huvela.occupational_health.exams_manage';
export const DETERMINE = 'huvela.occupational_health.determine';
export const CONFIGURE = 'huvela.occupational_health.configure';
export const OVERRIDE = 'huvela.occupational_health.override';
export const SELF = 'huvela.self.use';
export const HEALTH = 'health_occupational';
export const examKind = defineSubjectKind('occupational_exam');

export type Exam = typeof exam.$inferSelect;
export type Subject = Pick<Exam, 'relationshipId' | 'personId' | 'legalEntityId'>;
type Capability = Parameters<OperationContext['can']>[0];
export const tenant = (ctx: OperationContext, table: { organizationId: AnyPgColumn }) => eq(table.organizationId, ctx.organization.id);

export function refuse(rule: string, code: 'domain_rule_violated' | 'invalid_input' | 'not_found' | 'no_permission' = 'domain_rule_violated'): never {
  throw new HuvelaError(code, { details: { rule } });
}

export function requirePermission(ctx: OperationContext, capability: Capability): void {
  if (ctx.actor.kind !== 'machine' && !ctx.can(capability)) refuse('occupational_health_permission', 'no_permission');
}

export async function subjectOf(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  const facts = (await factsMany(ctx, { relationshipIds: [relationshipId], date, groups: [] })).get(relationshipId);
  const relationship = facts && (await relationshipsOf(ctx, { personId: facts.personId })).find(row => row.id === relationshipId);
  if (!facts || !relationship || relationship.recordState === 'cancelled') return null;
  return { relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId, kind: facts.kind, start: relationship.start, end: relationship.end };
}

export async function serving(ctx: OperationContext, legalEntityId: Id, date: LocalDate) {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const pack = packFor(entity);
  const rules = packHasExamRules(entity, date);
  return { rules, pin: `${pack.code}:${pack.release}:exams`, entity };
}

function packHasExamRules(entity: { country: string }, date: LocalDate): ExamRules {
  if (capability(entity, examRules, date).level !== 'unsupported') return portFor(entity, examRules, date);
  return { admissionRequired: () => false, ceiling: () => null, terminationDays: 0, terminationExempt: () => false, conclusions: { fit: 'fit', unfit: 'unfit' }, purposeCodes: {} };
}

export const readingDay = (ctx: OperationContext) => today(ctx.clock, TimeZone.utc);

export async function writeAccess(ctx: OperationContext, capability: Capability, subject: Subject, clinical = false): Promise<void> {
  requirePermission(ctx, capability);
  if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability, subject, classes: clinical ? [HEALTH, 'health_clinical'] : [HEALTH] });
}

/** Check the read even when no exam row has been opened. Only the health-class marker is projected. */
export async function mayRead(ctx: OperationContext, subject: Subject, capability: Capability, clinical = false): Promise<boolean> {
  if (!ctx.can(capability)) return false;
  const rows = await readWithAccess(ctx, {
    capability, tables: exam, subjectKind: relationshipKind, selfOnly: capability === SELF,
    subject: { person: anchorColumn(subject.personId), relationship: anchorColumn(subject.relationshipId), legalEntity: anchorColumn(subject.legalEntityId) },
    fields: { allowed: clinical ? [HEALTH, 'health_clinical'] : [HEALTH] },
    query: async ({ where, select }) => ctx.tx.select({ id: sql<Id>`${subject.relationshipId}::uuid`, allowed: sql<boolean>`true`, ...select }).from(sql`(select 1) as subject`).where(where),
  });
  return rows[0]?.allowed === true;
}

// The access predicate takes column expressions; a single known relationship supplies constants.
const anchorColumn = (id: Id) => sql`${id}::uuid` as unknown as AnyPgColumn;

export async function audit(ctx: CommandContext, operation: string, id: Id, row?: Subject, changes: readonly AuditChange[] = []): Promise<void> {
  await recordAuditEvent(ctx, {
    action: `occupational-health.${operation}`,
    changes,
    subject: { kind: examKind, id, ...(row ? { personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId } : {}) },
  });
}

export async function findExam(ctx: OperationContext, id: Id, lock = false): Promise<Exam | undefined> {
  const query = ctx.tx.select().from(exam).where(and(tenant(ctx, exam), eq(exam.id, id)));
  return (await (lock ? query.for('update') : query))[0];
}

export function history(ctx: OperationContext, relationshipId: Id) {
  return ctx.tx.select().from(exam).where(and(tenant(ctx, exam), eq(exam.relationshipId, relationshipId))).orderBy(desc(exam.performedOn), desc(exam.id));
}

export async function editing(ctx: CommandContext, id: Id, capability: Capability = MANAGE): Promise<Exam> {
  requirePermission(ctx, capability);
  const row = await findExam(ctx, id, true);
  if (!row) refuse('occupational_exam', 'not_found');
  await writeAccess(ctx, capability, row);
  ctx.expectVersion(row.version);
  return row;
}

export async function change(ctx: CommandContext, row: Exam, patch: Partial<typeof exam.$inferInsert>, action: string, changes?: readonly AuditChange[]): Promise<Exam> {
  const [saved] = await ctx.tx.update(exam).set({ ...patch, version: row.version + 1 }).where(and(tenant(ctx, exam), eq(exam.id, row.id))).returning(getTableColumns(exam));
  await audit(ctx, action, row.id, row, changes);
  return saved!;
}
