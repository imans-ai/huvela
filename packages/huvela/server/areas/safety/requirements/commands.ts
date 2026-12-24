import { and, desc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { defineCommand, defineQuery, type CommandContext } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { parseRelationshipPredicates, relationshipFacts, type RelationshipPredicate } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { activeAssignments, permission, rule, safetyRecordKind, tenant, versionOf } from '../exposure/store';
import { evidenceRequest } from '../equipment/issues';
import { safetyInstructionReceipt } from '../equipment/schema';
import { safetyView } from './access';
import { requirementsPack } from './ports';
import { safetyInstruction, safetyRequirementOutside, safetyRequirementRule } from './schema';
import type { Kind } from './domain/evaluation';

export const requirementsChanged = defineEventType('safety.requirements.changed.v1', z.object({ effectiveDate: LocalDate.schema, legalEntityId: Id.schema.optional() }));
const manage = 'huvela.safety.exposure_manage';
const rules = safetyRequirementRule;

async function changed(ctx: CommandContext, action: string, table: typeof rules | typeof safetyRequirementOutside | typeof safetyInstruction, id: Id, effectiveDate: LocalDate, legalEntityId?: Id) {
  const subject = { kind: safetyRecordKind, id };
  await recordAuditEvent(ctx, { action, subject, changes: [{ table, id, fields: [{ column: table.id, to: id }] }] });
  await publish(ctx, requirementsChanged, { subject, legalEntityId, data: { effectiveDate, legalEntityId } });
}

export const saveRule = defineCommand('safety.saveRule', async (ctx, input: {
  code: string; kind: Exclude<Kind, 'exam'>; target: string; from: LocalDate; predicates?: readonly RelationshipPredicate[];
  hazards?: string[]; activities?: string[]; blocks?: string[]; dueDays?: number; intervalDays?: number | null; sourceVersionId?: Id;
}) => {
  permission(ctx, manage);
  const code = input.code.trim();
  const target = input.target.trim();
  const dueDays = input.dueDays ?? 0;
  const intervalDays = input.intervalDays ?? null;
  if (!code || !target || !['equipment', 'training', 'instruction'].includes(input.kind) || !Number.isSafeInteger(dueDays) || dueDays < 0 || (intervalDays !== null && (!Number.isSafeInteger(intervalDays) || intervalDays <= 0))) rule('requirement_rule_details', 'invalid_input');
  const predicates = input.predicates?.length ? parseRelationshipPredicates(input.predicates) : [];
  const [prior] = await ctx.tx.select().from(rules).where(and(tenant(ctx, rules), eq(rules.code, code))).orderBy(desc(rules.version)).limit(1).for('update');
  if (prior) {
    ctx.expectVersion(prior.version);
    if (prior.from >= input.from) rule('requirement_rule_date_must_advance');
  }
  const id = newId();
  const version = (prior?.version ?? 0) + 1;
  const [row] = await ctx.tx.insert(rules).values({ id, organizationId: ctx.organization.id, code, kind: input.kind, target, predicates, hazards: input.hazards ?? [], activities: input.activities ?? [], blocks: input.blocks ?? [], from: input.from, dueDays, intervalDays, source: input.sourceVersionId ? 'technical_document' : 'organization', sourceVersionId: input.sourceVersionId, version }).onConflictDoNothing().returning();
  if (!row) return rule('requirement_rule_version', 'version_conflict');
  await changed(ctx, 'safety.requirement_rule.saved', rules, id, input.from);
  return row;
});

export const markHeldOutside = defineCommand('safety.markHeldOutside', async (ctx, input: { legalEntityId: Id; code: string; reason: string; from: LocalDate }) => {
  permission(ctx, manage);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (!input.reason.trim() || !portFor(entity, requirementsPack, input.from).rules.some(r => r.code === input.code)) rule('held_outside_requires_pack_rule_and_reason', 'invalid_input');
  const table = safetyRequirementOutside;
  const id = newId();
  const [row] = await ctx.tx.insert(table).values({ ...input, reason: input.reason.trim(), id, organizationId: ctx.organization.id }).onConflictDoNothing().returning();
  if (!row) return rule('held_outside_already_recorded', 'version_conflict');
  await changed(ctx, 'safety.requirement_rule.held_outside', table, id, input.from, entity.id);
  return row;
});

export const requirementRules = defineQuery('safety.requirementRules', async (ctx, input: { date: LocalDate }) => {
  permission(ctx, safetyView);
  const rows = await ctx.tx.select().from(rules).where(and(tenant(ctx, rules), lte(rules.from, input.date))).orderBy(desc(rules.version));
  return [...new Map([...rows].reverse().map(r => [r.code, r])).values()];
});

export const publishInstruction = defineCommand('safety.publishInstruction', async (ctx, input: { code: string; title: string; text: string; from: LocalDate; groupVersionId?: Id; activity?: string }) => {
  permission(ctx, 'huvela.safety.documents_manage');
  if (!input.code.trim() || !input.title.trim() || !input.text.trim() || Boolean(input.groupVersionId) === Boolean(input.activity?.trim())) rule('instruction_scope_and_content_required', 'invalid_input');
  if (input.groupVersionId) await versionOf(ctx, input.groupVersionId);
  const table = safetyInstruction;
  const [prior] = await ctx.tx.select().from(table).where(and(tenant(ctx, table), eq(table.code, input.code))).orderBy(desc(table.version)).limit(1).for('update');
  if (prior) {
    ctx.expectVersion(prior.version);
    if (prior.from >= input.from) rule('instruction_date_must_advance');
  }
  const id = newId();
  const [row] = await ctx.tx.insert(table).values({ id, organizationId: ctx.organization.id, code: input.code, title: input.title.trim(), from: input.from, groupVersionId: input.groupVersionId, activity: input.activity?.trim(), version: (prior?.version ?? 0) + 1 }).onConflictDoNothing().returning();
  if (!row) return rule('instruction_version', 'version_conflict');
  const assignments = await activeAssignments(ctx, input.from, {});
  const relationshipIds = [...new Set(assignments.filter(({ group, fact }) => input.groupVersionId ? group.id === input.groupVersionId : (fact.activities ?? group.activities).split(/[,;\s]+/).includes(input.activity!.trim())).map(({ slot }) => slot.relationshipId))];
  const recipients = await relationshipFacts(ctx, { relationshipIds, on: input.from });
  for (const recipient of recipients) {
    const request = await evidenceRequest(ctx, { ...recipient, id, title: row.title, lines: [String(input.from), input.text.trim()] });
    const receiptId = newId();
    await ctx.tx.insert(safetyInstructionReceipt).values({ ...recipient, id: receiptId, organizationId: ctx.organization.id, instructionId: id, requestId: request.id });
    await recordAuditEvent(ctx, { action: 'safety.instruction.requested', subject: { kind: safetyRecordKind, id, personId: recipient.personId, employmentRelationshipId: recipient.relationshipId, legalEntityId: recipient.legalEntityId }, changes: [{ table: safetyInstructionReceipt, id: receiptId, fields: [{ column: safetyInstructionReceipt.requestId, to: request.id }] }] });
  }
  await changed(ctx, 'safety.instruction.published', table, id, input.from);
  return { ...row, requested: recipients.length };
});
