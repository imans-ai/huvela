import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { linkedPersonOf } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { activeAnchor, authorizeSelf, careerConfigure, careerDenied, careerRefused, careerToday, inOrganization } from '../profile/access';
import { eligibilityRulesInput, evaluateRules } from './domain/rules';
import { eligibilitySource } from './ports';
import { careerEligibilityException as e, careerEligibilityRule as r } from './schema';

export const eligibilityExceptionKind = defineSubjectKind('career_eligibility_exception');
export const eligibilityRulesKind = defineSubjectKind('career_eligibility_rule');
const key = 'career.eligibility_exception';
const fallback = { kind: 'profile_holders', profile: 'hr_generalist', scopeFact: 'receiving_entity' } as const;
const exceptionScope = (ctx: OperationContext, id: Id) => and(inOrganization(ctx, e), eq(e.id, id));

async function onResolved(ctx: CommandContext, result: Resolution) {
  const [row] = await ctx.tx.select().from(e).where(exceptionScope(ctx, result.subject.id)).for('update');
  if (!row || row.state !== 'pending') throw careerRefused('exception_not_pending');
  await ctx.tx.update(e).set({ state: result.state, version: row.version + 1 }).where(exceptionScope(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'career.eligibility_exception.resolved', subject: { ...row, kind: eligibilityExceptionKind, employmentRelationshipId: row.relationshipId }, changes: [{ table: e, id: row.id, fields: [e.state] }] });
}

export const eligibilityExceptionType = defineRequestType({ key, subjectKind: eligibilityExceptionKind,
  labelKey: 'huvela.career_eligibility.exception', facts: { receiving_entity: 'legal_entity' }, excludeLineManager: true, soleAuthority: false,
  defaultRoute: { stages: [{ key: 'receiving_hr', approvers: [fallback], quorum: { kind: 'any' } }], fallback },
  link: () => '/huvela/me/career', onResolved,
});

const policyScope = (ctx: OperationContext) => and(inOrganization(ctx, r), eq(r.key, 'internal_postings'));
async function policy(ctx: OperationContext) {
  const [row] = await ctx.tx.select().from(r).where(policyScope(ctx));
  return { rules: row?.rules ?? [], version: row?.version ?? 0 };
}

export const eligibilityRules = defineQuery('career.eligibilityRules', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(careerConfigure)) throw careerDenied();
  return policy(ctx);
});

export const saveEligibilityRules = defineCommand('career.saveEligibilityRules', async (ctx, raw: z.input<typeof eligibilityRulesInput>) => {
  if (!ctx.can(careerConfigure)) throw careerDenied();
  const { rules } = eligibilityRulesInput.parse(raw);
  const [prior] = await ctx.tx.select().from(r).where(policyScope(ctx)).for('update');
  ctx.expectVersion(prior?.version ?? 0);
  const [row] = prior
    ? await ctx.tx.update(r).set({ rules, version: prior.version + 1 }).where(policyScope(ctx)).returning()
    : await ctx.tx.insert(r).values({ organizationId: ctx.organization.id, key: 'internal_postings', rules }).onConflictDoNothing().returning();
  if (!row) throw careerRefused('eligibility_rules_changed');
  await recordAuditEvent(ctx, { action: 'career.eligibility_rule.saved', subject: { kind: eligibilityRulesKind, id: row.id }, changes: [{ table: r, id: row.id, fields: [r.rules] }] });
  return { version: row.version, rules: row.rules };
});

export const internalEligibility = defineQuery('career.internalEligibility', async (ctx, input: { relationshipId: Id; postingId: Id; date: LocalDate }) => {
  const source = eligibilitySource();
  const actor = await linkedPersonOf(ctx);
  if (!source || !actor) return { status: 'hidden' } as const;
  const posting = await source.posting(ctx, input.postingId);
  if (!posting?.relationshipIds.includes(input.relationshipId)) return { status: 'hidden' } as const;
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.date });
  if (!facts || facts.personId !== actor) return { status: 'hidden' } as const;
  const { rules } = await policy(ctx);
  const applicable = rules.filter(rule => !posting.relaxedRules?.includes(rule.kind));
  const evidence = applicable.length ? await source.employment(ctx, input.relationshipId, input.date) : { jobFrom: null, trialOver: null, underNotice: null };
  const findings = evaluateRules(applicable, { ...evidence, date: input.date, serviceFrom: facts.serviceFrom, kind: facts.kind, sameLegalEntity: facts.legalEntityId === posting.legalEntityId });
  const blocker = findings.find(finding => finding.met !== 'yes');
  if (!blocker) return { status: 'eligible', findings } as const;
  const [exception] = await ctx.tx.select({ state: e.state }).from(e).where(and(inOrganization(ctx, e), eq(e.personId, actor), eq(e.relationshipId, input.relationshipId), eq(e.postingId, input.postingId)));
  if (exception?.state === 'approved') return { status: 'eligible', findings } as const;
  return { status: 'not_eligible', findings, reason: blocker.text, exceptionState: exception?.state ?? null,
    exceptionPath: `/huvela/me/career?posting=${input.postingId}&relationship=${input.relationshipId}` } as const;
});

export const requestEligibilityExceptionInput = z.object({ relationshipId: Id.schema, postingId: Id.schema, reason: z.string().trim().min(1).max(2000) });
export const requestEligibilityException = defineCommand('career.requestEligibilityException', async (ctx, raw: z.input<typeof requestEligibilityExceptionInput>) => {
  const input = requestEligibilityExceptionInput.parse(raw);
  const anchor = await activeAnchor(ctx, input.relationshipId);
  await authorizeSelf(ctx, anchor);
  const computed = await internalEligibility(ctx, { ...input, date: careerToday(ctx) });
  if (computed.status !== 'not_eligible') throw careerRefused('exception_not_applicable');
  const posting = await eligibilitySource()?.posting(ctx, input.postingId);
  if (!posting?.relationshipIds.includes(anchor.relationshipId)) throw careerRefused('exception_not_applicable');
  const [row] = await ctx.tx.insert(e).values({ organizationId: ctx.organization.id, ...input, personId: anchor.personId, legalEntityId: posting.legalEntityId, state: 'pending' })
    .onConflictDoNothing().returning();
  if (!row) throw careerRefused('exception_already_requested');
  const subject = { ...row, kind: eligibilityExceptionKind, employmentRelationshipId: row.relationshipId };
  const result = await openCase(ctx, { requestType: key, subject, revision: '1', facts: { receiving_entity: posting.legalEntityId } });
  if (result.status === 'not_coverable') throw careerRefused('exception_not_coverable');
  await ctx.tx.update(e).set({ caseId: result.caseId }).where(exceptionScope(ctx, row.id));
  await recordAuditEvent(ctx, { action: 'career.eligibility_exception.requested', subject, changes: [{ table: e, id: row.id, fields: [e.state, e.caseId] }] });
  return { id: row.id, caseId: result.caseId, version: row.version };
});
