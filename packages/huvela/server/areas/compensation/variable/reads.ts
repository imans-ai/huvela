import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { accessContext, readWithAccess } from '../../../kernel/access';
import { caseState } from '../../../kernel/approvals';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people, relationshipMatches } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import type { LocalDate } from '../../../kernel/time';
import { personNames } from '../../people';
import { award, awardRun, spotBudget, variableOverride, variablePlan, variablePlanVersion } from './schema';
import { MANAGE, approved, awardKind, covered, fail, permission, planOf, runOf, versionOf } from './store';

export const VARIABLE_ACTIVITY = 'compensation.variable_pay';

/** Read-only award lines for relationships already projected by the review's access policy. */
export async function linkedReviewAwards(ctx: OperationContext, input: { runIds: readonly Id[]; relationshipIds: readonly Id[] }) {
  if (!input.runIds.length || !input.relationshipIds.length) return [];
  return ctx.tx.select({ id: award.id, runId: award.runId, relationshipId: award.relationshipId,
    legalEntityId: award.legalEntityId, amount: award.amount, currency: award.currency, payment: award.payment }).from(award).where(and(
    eq(award.organizationId, ctx.organization.id), inArray(award.runId, [...input.runIds]), inArray(award.relationshipId, [...input.relationshipIds]),
    eq(award.decision, 'approved'), activeOnly(ctx, { activity: VARIABLE_ACTIVITY, person: award.personId, legalEntity: award.legalEntityId }),
  )).orderBy(award.payment, award.id);
}

export const awards = defineQuery('compensation.awards', async (ctx, input: { relationshipId?: Id; runId?: Id; self?: boolean; spot?: boolean }) => {
  const self = input.self === true;
  if (!self && !input.relationshipId && !input.runId && !input.spot) fail('invalid_scope', 'invalid_input');
  const rows = await readWithAccess(ctx, {
    capability: self ? 'huvela.self.use' : MANAGE,
    selfOnly: self,
    subjectKind: awardKind,
    subject: { person: award.personId, relationship: award.relationshipId, legalEntity: award.legalEntityId },
    tables: [award],
    query: ({ where, select }) => ctx.tx.select({
      ...select,
      id: award.id, runId: award.runId, relationshipId: award.relationshipId, personId: award.personId, amount: award.amount,
      currency: award.currency, nature: award.nature, missing: award.missing, payment: award.payment,
      decision: award.decision, delivery: award.delivery, deliveryReason: award.deliveryReason, settlement: award.settlement, version: award.version,
    }).from(award).where(and(
      eq(award.organizationId, ctx.organization.id), where,
      self ? eq(award.decision, 'approved') : undefined,
      input.relationshipId ? eq(award.relationshipId, input.relationshipId) : undefined,
      input.runId ? eq(award.runId, input.runId) : undefined,
      input.spot ? isNotNull(award.spotBudgetId) : undefined,
      activeOnly(ctx, { activity: VARIABLE_ACTIVITY, person: award.personId, legalEntity: award.legalEntityId }),
    )).orderBy(desc(award.payment), desc(award.id)).limit(200),
  });
  const { names } = await personNames(ctx, { ids: rows.flatMap(row => row.personId ? [row.personId] : []), purpose: 'everyday' });
  return rows.map(({ personId, ...row }) => ({ ...row, personName: personId ? names[personId] ?? null : null }));
});

export const participation = defineQuery('compensation.variableParticipation', async (ctx, input: { relationshipId: Id; date: LocalDate; self?: boolean }) => {
  const self = input.self === true;
  const capability = self ? 'huvela.self.use' : MANAGE;
  permission(ctx, capability);
  const subject = await people(ctx).employment(ctx, input);
  if (!subject) return [];
  // Only return targets pinned to a run and allowed by its personal-data read.
  const visible = await readWithAccess(ctx, {
    capability, selfOnly: self, subjectKind: awardKind,
    subject: { person: award.personId, relationship: award.relationshipId, legalEntity: award.legalEntityId }, tables: [award],
    query: ({ where, select }) => ctx.tx.select({ ...select, id: award.id, runId: award.runId, snapshot: award.snapshot }).from(award)
      .where(and(eq(award.organizationId, ctx.organization.id), eq(award.relationshipId, input.relationshipId), where,
        activeOnly(ctx, { activity: VARIABLE_ACTIVITY, person: award.personId, legalEntity: award.legalEntityId }),
        self ? eq(award.decision, 'approved') : undefined)),
  });
  const runs = new Map(visible.map(item => [item.runId, item]));
  const fact = (await people(ctx).relationshipFacts(ctx, { on: input.date, relationshipIds: [input.relationshipId] }))[0];
  if (!fact && !runs.size) return [];
  if (self && !(await accessContext(ctx)).relationshipIds.includes(input.relationshipId)) return [];
  if (!self) await covered(ctx, MANAGE, subject);
  const planIds = await ctx.tx.select({ id: variablePlan.id, name: variablePlan.name }).from(variablePlan).where(and(eq(variablePlan.organizationId, ctx.organization.id), eq(variablePlan.legalEntityId, subject.legalEntityId)));
  if (!planIds.length) return [];
  const versions = await ctx.tx.select().from(variablePlanVersion).where(and(eq(variablePlanVersion.organizationId, ctx.organization.id), inArray(variablePlanVersion.planId, planIds.map(row => row.id))));
  const out = [];
  for (const version of versions) {
    const { terms } = version;
    if (input.date < terms.period.from || input.date > terms.period.to || !await approved(ctx, version.approvalCaseId)) continue;
    const overrides = await ctx.tx.select().from(variableOverride).where(and(eq(variableOverride.organizationId, ctx.organization.id), eq(variableOverride.planId, version.planId), eq(variableOverride.relationshipId, input.relationshipId))).orderBy(desc(variableOverride.createdAt), desc(variableOverride.id));
    let override: typeof variableOverride.$inferSelect | undefined;
    for (const item of overrides) {
      if (item.validFrom <= input.date && input.date <= item.validTo && await approved(ctx, item.approvalCaseId)) {
        override = item;
        break;
      }
    }
    if (override?.mode === 'exclude' || (override?.mode !== 'include' && (!fact || !relationshipMatches(terms.eligibility, fact, input.date)))) continue;
    const runRows = await ctx.tx.select({ id: awardRun.id }).from(awardRun).where(and(eq(awardRun.organizationId, ctx.organization.id), eq(awardRun.versionId, version.id)));
    const pinned = runRows.map(r => runs.get(r.id)?.snapshot?.target).find(target => target !== undefined);
    out.push({ planId: version.planId, versionId: version.id, name: planIds.find(item => item.id === version.planId)?.name ?? '', period: terms.period, target: pinned ?? null });
  }
  return out;
});

export const variableWorkspace = defineQuery('compensation.variableWorkspace', async (ctx, input: { planId?: Id; versionId?: Id; runId?: Id; spot?: boolean }) => {
  permission(ctx, MANAGE);
  const org = ctx.organization.id;
  const roster = await ctx.tx.select().from(variablePlan).where(eq(variablePlan.organizationId, org)).orderBy(desc(variablePlan.id)).limit(200);
  const plans = [];
  for (const plan of roster) {
    try {
      await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
      plans.push(plan);
    }
    catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'no_access') throw error;
    }
  }
  const run = input.runId ? await runOf(ctx, input.runId) : null;
  const version = input.versionId || run ? await versionOf(ctx, input.versionId ?? run!.versionId) : null;
  const planId = version?.planId ?? input.planId;
  const plan = planId ? await planOf(ctx, planId) : null;
  if (plan) await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
  const selected = plan ? await ctx.tx.select().from(variablePlanVersion).where(and(eq(variablePlanVersion.organizationId, org), eq(variablePlanVersion.planId, plan.id))).orderBy(desc(variablePlanVersion.id)) : [];
  const versions = await Promise.all(selected.map(async row => ({ id: row.id, period: row.terms.period, terms: row.terms, warnings: row.warnings, approvalCaseId: row.approvalCaseId, state: (await caseState(ctx, { caseId: row.approvalCaseId }))?.state ?? 'unknown' })));
  const runs = version ? await ctx.tx.select().from(awardRun).where(and(eq(awardRun.organizationId, org), eq(awardRun.versionId, version.id))) : [];
  const budgets = [];
  if (input.spot) {
    for (const budget of await ctx.tx.select().from(spotBudget).where(eq(spotBudget.organizationId, org)).limit(200)) {
      try {
        await covered(ctx, MANAGE, { personId: null, legalEntityId: budget.legalEntityId, unitId: budget.unitId });
        budgets.push(budget);
      }
      catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'no_access') throw error;
      }
    }
  }
  return { plans, plan, versions, versionId: version?.id ?? null, runs, run, budgets, awards: run || input.spot ? await awards(ctx, run ? { runId: run.id } : { spot: true }) : [] };
});
