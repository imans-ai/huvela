import { createHash } from 'node:crypto';
import { and, eq, gt, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type RelationshipFacts, relationshipFacts, relationshipMatches } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { plansOn } from '../plans/plans';
import { benefitsPlan } from '../plans/schema';
import { MANAGE, SELF, VIEW, exceptionKind, planKind, refuse, subjectColumns, subjectRow } from '../shared';
import { EXCEPTION_DECISIONS, benefitsEligibilityException } from './schema';

type Scope = { relationshipId: Id; date: LocalDate; planId?: Id };
type Exception = typeof benefitsEligibilityException.$inferSelect;
type PlanOnDate = Awaited<ReturnType<typeof plansOn>>[number];

export async function evaluateOffers(ctx: OperationContext, scope: Scope, facts: RelationshipFacts) {
  const b = benefitsEligibilityException;
  const plans = await plansOn(ctx, { legalEntityId: facts.legalEntityId, date: scope.date, ...(scope.planId ? { planId: scope.planId } : {}) });
  const exceptions = await ctx.tx.select().from(b).where(and(
    eq(b.organizationId, ctx.organization.id), eq(b.relationshipId, facts.relationshipId), eq(b.legalEntityId, facts.legalEntityId),
    lte(b.from, scope.date), or(isNull(b.until), gt(b.until, scope.date)),
  ));
  const byPlan = new Map(exceptions.map(row => [row.planId, row]));
  return plans.map(plan => evaluate(plan, facts, byPlan.get(plan.id)));
}

function evaluate(plan: PlanOnDate, facts: RelationshipFacts, exception: Exception | undefined) {
  const predicateGroups = (plan.terms.predicateGroups ?? [[]]).map(group => group.map(predicate => relationshipMatches([predicate], facts, facts.on)));
  const allowedByRule = predicateGroups.some(group => group.every(Boolean))
    && LocalDate.addDays(facts.start, plan.terms.waitingDays ?? 0) <= facts.on;
  const eligible = exception ? exception.decision === 'include' : allowedByRule;
  const quoteToken = createHash('sha256').update(JSON.stringify([facts.relationshipId, facts.on, plan.terms.id, exception?.id ?? null, eligible])).digest('hex');
  return { plan, eligible, allowedByRule, predicateGroups, exception: exception?.decision ?? null, quoteToken };
}

async function readOffers(ctx: OperationContext, input: Scope & { self?: boolean }) {
  const capability = input.self ? SELF : VIEW;
  if (!ctx.can(capability)) throw refuse('no_permission', 'permission_required');
  const date = LocalDate.parse(input.date);
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: date });
  if (!facts) return [];
  const visible = await readWithAccess(ctx, {
    capability, selfOnly: input.self ?? false, subject: subjectColumns, subjectKind: planKind,
    tables: benefitsEligibilityException, fields: { eligibility: ['employment'] },
    query: async ({ where, select }) => await ctx.tx.select({ id: sql<Id>`${subjectColumns.relationship}`, eligibility: sql<boolean>`true`,
      accessRules: select.accessRules, accessPersonId: sql<Id>`${select.accessPersonId}` })
      .from(subjectRow(facts)).where(where),
  });
  if (!visible[0]?.eligibility) return [];
  return evaluateOffers(ctx, { ...input, date }, facts);
}

export const offerFor = defineQuery('benefits.offerFor', readOffers);

/** Composition port: the consuming election owns the subject access check. Never an HTTP read. */
export async function choiceOffers(ctx: OperationContext, input: Scope) {
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.date });
  if (!facts || facts.start > input.date || (facts.end && facts.end < input.date)) return [];
  return evaluateOffers(ctx, input, facts);
}
export const eligibility = defineQuery('benefits.eligibility', async (ctx, input: Scope & { self?: boolean }) => {
  const offers = await readOffers(ctx, input);
  return offers.map(({ plan, eligible, allowedByRule, predicateGroups, exception }) => ({ planId: plan.id, eligible, allowedByRule, predicateGroups, exception }));
});

type ExceptionInput = Pick<Exception, 'relationshipId' | 'planId' | 'from' | 'decision' | 'reason'> & { until?: LocalDate; evidenceId?: Id };

export const saveEligibilityException = defineCommand('benefits.saveEligibilityException', async (ctx, input: ExceptionInput) => {
  const from = LocalDate.parse(input.from);
  const until = input.until ? LocalDate.parse(input.until) : null;
  const reason = input.reason.trim();
  if (!reason || reason.length > 1000 || (until && from >= until) || !EXCEPTION_DECISIONS.includes(input.decision)) {
    throw refuse('invalid_input', 'invalid_exception');
  }
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: from });
  if (!facts) throw refuse('not_found', 'relationship_not_found');
  const { relationshipId, personId, legalEntityId } = facts;
  await authorize(ctx, { capability: MANAGE, subject: { relationshipId, personId, legalEntityId }, classes: ['employment'] });
  const org = ctx.organization.id;
  const [identity] = await ctx.tx.select({ id: benefitsPlan.id }).from(benefitsPlan)
    .where(and(eq(benefitsPlan.organizationId, org), eq(benefitsPlan.id, input.planId))).for('update');
  if (!identity) throw refuse('not_found', 'plan_not_found');
  const [plan] = await plansOn(ctx, { ...input, legalEntityId: facts.legalEntityId, date: from });
  if (!plan || (plan.terms.until && (!until || until > plan.terms.until))) throw refuse('invalid_input', 'exception_outside_version');
  if (input.decision === 'exclude' && (plan.terms.source === 'law' || plan.terms.source === 'collective_clause')) {
    throw refuse('domain_rule_violated', 'mandatory_plan_exception');
  }
  const b = benefitsEligibilityException;
  const [overlap] = await ctx.tx.select({ id: b.id }).from(b).where(and(eq(b.organizationId, org), eq(b.planId, plan.id),
    eq(b.relationshipId, facts.relationshipId), until ? lt(b.from, until) : undefined, or(isNull(b.until), gt(b.until, from)))).limit(1);
  if (overlap) throw refuse('domain_rule_violated', 'overlapping_exception');
  if (ctx.actor.kind !== 'user') throw refuse('no_access', 'exception_requires_author');
  const [saved] = await ctx.tx.insert(b).values({ organizationId: org, planId: plan.id, legalEntityId: facts.legalEntityId,
    personId: facts.personId, relationshipId: facts.relationshipId, from, until, decision: input.decision, reason,
    evidenceId: input.evidenceId ?? null, authorUserId: ctx.actor.userId }).returning();
  await recordAuditEvent(ctx, { action: 'benefits.eligibility_exception.saved', subject: { kind: exceptionKind, id: saved!.id, personId, legalEntityId, employmentRelationshipId: relationshipId },
    changes: [{ table: b, id: saved!.id, fields: [{ column: b.decision, to: input.decision }, { column: b.reason, to: reason }] }] });
  return saved!;
});
