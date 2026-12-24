import type { PermissionCode } from '@imans/app-kit';
import { and, eq } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { caseState } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { packFor, portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { type EmploymentFacts, people } from '../../../kernel/people-port';
import { Money } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { award, awardRun, variablePlan, variablePlanVersion } from './schema';
import { variablePackPort } from './ports';

export const MANAGE = 'huvela.variable_pay.manage';
export const CLASSIFY = 'huvela.variable_pay.classify';
export const DELIVER = 'huvela.variable_pay.deliver';
export const EXPORT = 'huvela.compensation.export';
export const NOMINATE = 'huvela.variable_pay.nominate';
export const planKind = defineSubjectKind('compensation_variable_plan');
export const versionKind = defineSubjectKind('compensation_variable_plan_version');
export const overrideKind = defineSubjectKind('compensation_variable_override');
export const runKind = defineSubjectKind('compensation_award_run');
export const awardKind = defineSubjectKind('compensation_award');
export const budgetKind = defineSubjectKind('compensation_spot_budget');

export type PlanRow = typeof variablePlan.$inferSelect;
export type VersionRow = typeof variablePlanVersion.$inferSelect;
export type RunRow = typeof awardRun.$inferSelect;
export type AwardRow = typeof award.$inferSelect;

export function fail(rule: string, code: 'invalid_input' | 'not_found' | 'domain_rule_violated' | 'unsupported' = 'domain_rule_violated'): never {
  throw new HuvelaError(code, { message: `compensation.variable: ${rule}`, i18nKey: `huvela.compensation.variable.errors.${rule}`, details: { rule } });
}

export function permission(ctx: OperationContext, capability: PermissionCode): void {
  if (!ctx.can(capability)) throw new HuvelaError('no_permission', { params: { permission: capability } });
}

export async function covered(ctx: OperationContext, capability: PermissionCode, subject: { personId: Id | null; legalEntityId: Id; relationshipId?: Id; unitId?: Id }, compensation = true): Promise<void> {
  await authorize(ctx, { capability, subject, classes: compensation ? ['compensation'] : [] });
}

export async function employment(ctx: OperationContext, relationshipId: Id, legalEntityId: Id): Promise<EmploymentFacts> {
  const subject = await people(ctx).employment(ctx, { relationshipId });
  if (!subject || subject.legalEntityId !== legalEntityId) fail('not_found', 'not_found');
  return subject;
}

export function required(value: string): string {
  const result = value.trim();
  if (!result || result.length > 2000) fail('required_text', 'invalid_input');
  return result;
}

export function nonnegative(value: string, currency: string): Money {
  if (!/^\d{1,18}(\.\d{1,4})?$/.test(value)) fail('invalid_amount', 'invalid_input');
  return Money.parse(value, currency);
}

export async function rulesOf(ctx: OperationContext, legalEntityId: Id, on: LocalDate) {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  if (!entity) fail('not_found', 'not_found');
  return { packRelease: packFor(entity).release, rules: portFor(entity, variablePackPort, on) };
}

export async function planOf(ctx: OperationContext, id: Id, lock = false): Promise<PlanRow> {
  const query = ctx.tx.select().from(variablePlan).where(and(eq(variablePlan.organizationId, ctx.organization.id), eq(variablePlan.id, id)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) fail('not_found', 'not_found');
  return row;
}

export async function versionOf(ctx: OperationContext, id: Id): Promise<VersionRow> {
  const [row] = await ctx.tx.select().from(variablePlanVersion).where(and(eq(variablePlanVersion.organizationId, ctx.organization.id), eq(variablePlanVersion.id, id)));
  if (!row) fail('not_found', 'not_found');
  return row;
}

export async function runOf(ctx: OperationContext, id: Id, lock = false): Promise<RunRow> {
  const query = ctx.tx.select().from(awardRun).where(and(eq(awardRun.organizationId, ctx.organization.id), eq(awardRun.id, id)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) fail('not_found', 'not_found');
  return row;
}

export async function awardOf(ctx: OperationContext, id: Id, lock = false): Promise<AwardRow> {
  const query = ctx.tx.select().from(award).where(and(eq(award.organizationId, ctx.organization.id), eq(award.id, id)));
  const [row] = lock ? await query.for('update') : await query;
  if (!row) fail('not_found', 'not_found');
  return row;
}

export async function rowsOf(ctx: OperationContext, id: Id, lock = false): Promise<AwardRow[]> {
  const query = ctx.tx.select().from(award).where(and(eq(award.organizationId, ctx.organization.id), eq(award.runId, id))).orderBy(award.id);
  return lock ? query.for('update') : query;
}

export async function updateAward(ctx: CommandContext, row: AwardRow, values: Partial<AwardRow>): Promise<AwardRow> {
  const [saved] = await ctx.tx.update(award).set({ ...values, version: row.version + 1 }).where(and(eq(award.organizationId, ctx.organization.id), eq(award.id, row.id))).returning();
  return saved!;
}

export async function updateRun(ctx: CommandContext, row: RunRow, values: Partial<RunRow>): Promise<RunRow> {
  const [saved] = await ctx.tx.update(awardRun).set({ ...values, version: row.version + 1 }).where(and(eq(awardRun.organizationId, ctx.organization.id), eq(awardRun.id, row.id))).returning();
  return saved!;
}

export async function approved(ctx: OperationContext, caseId: Id): Promise<boolean> {
  return (await caseState(ctx, { caseId }))?.state === 'approved';
}

export async function auditAward(ctx: CommandContext, action: string, row: AwardRow): Promise<void> {
  await recordAuditEvent(ctx, {
    action: `compensation.award.${action}`,
    subject: { kind: awardKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    changes: [{ table: award, id: row.id, fields: [award.amount, award.decision, award.delivery, award.settlement, award.revision] }],
  });
}
