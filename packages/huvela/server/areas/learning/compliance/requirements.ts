import { and, desc, eq, lte } from 'drizzle-orm';
import { z } from 'zod';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { parseRelationshipPredicates, relationshipPredicatesSchema } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { absent, learningManage, refuse, requireLearning } from '../catalogue/access';
import { certificationCode } from '../certifications/model';
import { learningExempt, policiesOn } from '../certifications/policies';
import { relationshipAt } from '../certifications/recognitions';
import { learningExemption, learningRequirement as t } from './schema';

const due = z.discriminatedUnion('kind', [z.object({ kind: z.literal('before_start') }), z.object({ kind: z.literal('within_days'), days: z.number().int().min(0).max(3650) }), z.object({ kind: z.literal('by_date'), date: LocalDate.schema })]);
const schema = z.object({ code: certificationCode, certificationCode, effectiveFrom: LocalDate.schema, applicability: relationshipPredicatesSchema, due, exemptible: z.boolean().default(false) });

export async function requirementsOn(ctx: OperationContext, date: LocalDate) {
  const rows = await ctx.tx.select().from(t).where(and(eq(t.organizationId, ctx.organization.id), lte(t.effectiveFrom, date))).orderBy(desc(t.effectiveFrom));
  const current = new Map<string, typeof t.$inferSelect>();
  for (const row of rows) if (!current.has(row.code)) current.set(row.code, row);
  return [...current.values()];
}

export const saveRequirement = defineCommand('learning.saveRequirement', async (ctx, input: z.input<typeof schema>) => {
  requireLearning(ctx, learningManage);
  const { code, certificationCode, effectiveFrom, applicability, due, exemptible } = schema.parse(input);
  if (!(await policiesOn(ctx, effectiveFrom)).has(certificationCode)) refuse('unknown_organization_certification');
  const [row] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, code, certificationCode, effectiveFrom, policy: { applicability: [...parseRelationshipPredicates(applicability)], due, exemptible } }).onConflictDoNothing().returning();
  if (!row) refuse('requirement_revision_exists');
  await recordAuditEvent(ctx, { action: 'learning.requirement.saved', subject: { kind: 'learning_requirement', id: row.id } });
  return row;
});

export const exempt = defineCommand('learning.exempt', async (ctx, input: { relationshipId: Id; source?: string; requirementId?: Id; reason: string; from?: LocalDate; until: LocalDate; evidenceId?: Id }) => {
  if (input.source && input.source !== 'learning') refuse('external_requirement_not_exemptible');
  const from = input.from ?? LocalDate.parse(ctx.clock.now().slice(0, 10));
  const subject = await relationshipAt(ctx, input.relationshipId, from);
  await authorize(ctx, { capability: learningExempt, subject, classes: ['development'] });
  const requirement = (await requirementsOn(ctx, from)).find(row => row.id === input.requirementId);
  if (!requirement) absent('learning_requirement');
  const reason = input.reason.trim();
  if (!requirement.policy.exemptible || !reason || input.until < from) refuse('invalid_certification_exemption');
  const [row] = await ctx.tx.insert(learningExemption).values({ organizationId: ctx.organization.id, relationshipId: subject.relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId,
    requirementId: requirement.id, reason, from, until: input.until, evidenceId: input.evidenceId, decidedBy: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId,
  }).returning();
  await recordAuditEvent(ctx, { action: 'learning.requirement.exempted', subject: { kind: 'learning_requirement', id: requirement.id,
    personId: subject.personId, employmentRelationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId }, reason });
  return row!;
});
