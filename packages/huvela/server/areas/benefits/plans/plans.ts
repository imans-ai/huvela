import { and, asc, desc, eq, gt, isNull, lt, lte, or } from 'drizzle-orm';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Money } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { partyChoicesForRole, partyNames } from '../../people';
import { CONFIGURE, VIEW, planKind, refuse, requirePermission } from '../shared';
import { benefitsRegulation } from './ports';
import { benefitsPlan, benefitsPlanVersion } from './schema';
import { BENEFIT_KINDS, COUNTING_RULES, DELIVERIES, ENROLMENT_MODES, SOURCES, type PlanTerms, planTermsSchema } from './terms';

type Plan = typeof benefitsPlan.$inferSelect;
type Version = typeof benefitsPlanVersion.$inferSelect;
export type SavePlanInput = Pick<Plan, 'name' | 'kind' | 'delivery'> & { id?: Id; regulatoryProfile?: string };
export type PublishPlanVersionInput = Pick<Version, 'planId' | 'legalEntityId' | 'from' | 'source' | 'mode' | 'counting'> & { until?: LocalDate; replacesId?: Id } & PlanTerms;

async function persistPlan(ctx: CommandContext, input: SavePlanInput) {
  requirePermission(ctx, CONFIGURE);
  const name = input.name.trim();
  if (!name || name.length > 160 || !BENEFIT_KINDS.includes(input.kind) || !DELIVERIES.includes(input.delivery)) {
    throw refuse('invalid_input', 'invalid_plan');
  }
  const org = ctx.organization.id;
  const values = { name, kind: input.kind, delivery: input.delivery, regulatoryProfile: input.regulatoryProfile?.trim() || null };
  let saved: Plan | undefined;
  if (input.id) {
    const match = and(eq(benefitsPlan.organizationId, org), eq(benefitsPlan.id, input.id));
    const [prior] = await ctx.tx.select().from(benefitsPlan).where(match).for('update');
    if (!prior) throw refuse('not_found', 'plan_not_found');
    ctx.expectVersion(prior.version);
    if (prior.kind !== values.kind || prior.delivery !== values.delivery || prior.regulatoryProfile !== values.regulatoryProfile) {
      const [published] = await ctx.tx.select({ id: benefitsPlanVersion.id }).from(benefitsPlanVersion)
        .where(and(eq(benefitsPlanVersion.organizationId, org), eq(benefitsPlanVersion.planId, prior.id))).limit(1);
      if (published) throw refuse('domain_rule_violated', 'published_plan_identity');
    }
    [saved] = await ctx.tx.update(benefitsPlan).set({ ...values, version: prior.version + 1 }).where(match).returning();
  }
  else {
    [saved] = await ctx.tx.insert(benefitsPlan).values({ organizationId: org, ...values }).returning();
  }
  await recordAuditEvent(ctx, { action: 'benefits.plan.saved', subject: { kind: planKind, id: saved!.id }, changes: [{ table: benefitsPlan, id: saved!.id, fields: [{ column: benefitsPlan.name, to: name }] }] });
  return saved!;
}

export const savePlan = defineCommand('benefits.savePlan', persistPlan);

export const benefitProviderChoices = defineQuery('benefits.providerChoices', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, CONFIGURE);
  return partyChoicesForRole(ctx, 'provider');
});

export const publishPlanVersion = defineCommand('benefits.publishPlanVersion', async (ctx, input: PublishPlanVersionInput) => {
  requirePermission(ctx, CONFIGURE);
  const { planId, legalEntityId, source, mode, counting, replacesId, ...details } = input;
  const from = LocalDate.parse(details.from);
  const until = details.until ? LocalDate.parse(details.until) : null;
  const terms = planTermsSchema.safeParse(details);
  if (!terms.success || (until && from >= until) || !SOURCES.includes(source) || !ENROLMENT_MODES.includes(mode) || !COUNTING_RULES.includes(counting)) {
    throw refuse('invalid_input', 'invalid_plan_version');
  }
  if (source === 'collective_clause' && terms.data.options.some(option => !option.parameter)) {
    throw refuse('invalid_input', 'clause_parameter_required');
  }
  Money.zero(terms.data.currency);
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  if (!entity) throw refuse('not_found', 'entity_not_found');
  const org = ctx.organization.id;
  const [plan] = await ctx.tx.select().from(benefitsPlan)
    .where(and(eq(benefitsPlan.organizationId, org), eq(benefitsPlan.id, planId))).for('update');
  if (!plan) throw refuse('not_found', 'plan_not_found');
  if (terms.data.providerId) {
    const providerId = terms.data.providerId as Id;
    const party = (await partyNames(ctx, [providerId])).get(providerId);
    if (!party?.roles.includes('provider')) throw refuse('invalid_input', 'invalid_plan_version');
  }
  if (plan.regulatoryProfile) {
    const profile = portFor(entity, benefitsRegulation, from).profiles[plan.regulatoryProfile];
    if (!profile || profile.kind !== plan.kind || !profile.deliveries.includes(plan.delivery)) throw refuse('invalid_input', 'invalid_regulatory_profile');
  }
  const v = benefitsPlanVersion;
  const [overlap] = await ctx.tx.select({ id: v.id, from: v.from, until: v.until }).from(v).where(and(
    eq(v.organizationId, org), eq(v.planId, planId), eq(v.legalEntityId, legalEntityId),
    until ? lt(v.from, until) : undefined,
    or(isNull(v.until), gt(v.until, from)),
  )).orderBy(desc(v.from)).limit(1);
  // The predecessor is never updated: old entitlements and enrolments keep their exact pin.
  // A successor inherits the predecessor's end so the older terms can never resume by accident.
  if (replacesId ? (!overlap || overlap.id !== replacesId || overlap.from >= from || overlap.until !== until) : !!overlap) {
    throw refuse('domain_rule_violated', 'overlapping_plan_version');
  }
  const [saved] = await ctx.tx.insert(v).values({ organizationId: org, planId, legalEntityId, from, until, source, mode, counting, terms: terms.data }).returning();
  await recordAuditEvent(ctx, { action: 'benefits.plan_version.published', subject: { kind: planKind, id: planId, legalEntityId }, changes: [{ table: v, id: saved!.id, fields: [{ column: v.from, to: from }] }] });
  return saved!;
});

/** Internal catalogue projection; callers that add personal facts authorize those facts separately. */
export async function plansOn(ctx: OperationContext, input: { legalEntityId: Id; date: LocalDate; planId?: Id }) {
  const p = benefitsPlan;
  const v = benefitsPlanVersion;
  const rows = await ctx.tx.selectDistinctOn([p.name, p.id], { plan: p, version: v }).from(v)
    .innerJoin(p, and(eq(p.organizationId, v.organizationId), eq(p.id, v.planId)))
    .where(and(eq(v.organizationId, ctx.organization.id), eq(v.legalEntityId, input.legalEntityId),
      input.planId ? eq(v.planId, input.planId) : undefined, lte(v.from, input.date), or(isNull(v.until), gt(v.until, input.date))))
    .orderBy(asc(p.name), asc(p.id), desc(v.from));
  return rows.map(({ plan, version }) => {
    const { terms, ...published } = version;
    return { ...plan, terms: { ...published, ...terms } };
  });
}

export const benefitPlans = defineQuery('benefits.benefitPlans', async (ctx, input: Parameters<typeof plansOn>[1]) => {
  if (!ctx.can(CONFIGURE)) requirePermission(ctx, VIEW);
  return plansOn(ctx, input);
});

/** The configuration catalogue includes plans without versions and all effective periods. */
export const benefitSettings = defineQuery('benefits.settings', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, CONFIGURE);
  const org = ctx.organization.id;
  const plans = await ctx.tx.select().from(benefitsPlan)
    .where(eq(benefitsPlan.organizationId, org)).orderBy(asc(benefitsPlan.name), asc(benefitsPlan.id));
  const versions = await ctx.tx.select().from(benefitsPlanVersion)
    .where(eq(benefitsPlanVersion.organizationId, org)).orderBy(asc(benefitsPlanVersion.from), asc(benefitsPlanVersion.id));
  const entities = new Map((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id, entity.legalName]));
  const providers = await partyNames(ctx, versions.map(row => (row.terms.providerId ?? null) as Id | null));
  const grouped = new Map<Id, typeof versions>();
  for (const row of versions) {
    const group = grouped.get(row.planId) ?? [];
    group.push(row);
    grouped.set(row.planId, group);
  }
  return plans.map((plan) => {
    const history = grouped.get(plan.id) ?? [];
    const nextStart = new Map<Id, LocalDate>();
    const effectiveEnds = new Map<Id, LocalDate | null>();
    for (const row of history.slice().reverse()) {
      const next = nextStart.get(row.legalEntityId);
      effectiveEnds.set(row.id, next && (!row.until || next < row.until) ? next : row.until);
      nextStart.set(row.legalEntityId, row.from);
    }
    return { ...plan, versions: history.map(row => ({
      id: row.id, from: row.from, until: effectiveEnds.get(row.id) ?? null, publishedUntil: row.until, source: row.source, mode: row.mode,
      legalEntityId: row.legalEntityId, counting: row.counting, terms: row.terms,
      entityName: entities.get(row.legalEntityId) ?? null,
      waitingDays: row.terms.waitingDays ?? 0,
      predicateGroups: row.terms.predicateGroups ?? [],
      providerName: row.terms.providerId ? providers.get(row.terms.providerId as Id)?.name ?? null : null,
      hasProvider: Boolean(row.terms.providerId),
      options: row.terms.options.map(({ code, name }) => ({ code, name })),
      contractReference: row.terms.contractReference ?? null,
    })) };
  });
});

export const renameBenefitPlan = defineCommand('benefits.renamePlan', async (ctx, input: { id: Id; name: string }) => {
  requirePermission(ctx, CONFIGURE);
  const [plan] = await ctx.tx.select().from(benefitsPlan)
    .where(and(eq(benefitsPlan.organizationId, ctx.organization.id), eq(benefitsPlan.id, input.id))).limit(1);
  if (!plan) throw refuse('not_found', 'plan_not_found');
  return persistPlan(ctx, { id: plan.id, name: input.name, kind: plan.kind, delivery: plan.delivery, regulatoryProfile: plan.regulatoryProfile ?? undefined });
});
