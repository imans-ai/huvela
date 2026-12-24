import { and, eq } from 'drizzle-orm';
import { openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { parseRelationshipPredicates } from '../../../kernel/people-port';
import { Rate, currency } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { type Classification, type Instrument, type PlanKind, payInputs } from './ports';
import { type PlanTerms, measureResult, natureClassification, planInstrument, variableOverride, variablePlan, variablePlanVersion } from './schema';
import { CLASSIFY, MANAGE, approved, covered, employment, fail, nonnegative, overrideKind, planKind, planOf, required, rulesOf, versionKind, versionOf } from './store';

export const PLAN_APPROVAL = 'compensation.variable_plan_version';
export const TARGET_APPROVAL = 'compensation.variable_target';

export const savePlan = defineCommand('compensation.saveVariablePlan', async (ctx, input: { id?: Id; name: string; legalEntityId: Id; currency: string; kind: PlanKind; payElementClass: string }) => {
  await covered(ctx, MANAGE, { personId: null, legalEntityId: input.legalEntityId }, false);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  if (!entity) fail('not_found', 'not_found');
  const current = input.id ? await planOf(ctx, input.id, true) : null;
  const fields = { name: required(input.name), legalEntityId: entity.id, currency: currency(input.currency).code, kind: input.kind, payElementClass: required(input.payElementClass) };
  if (current) {
    ctx.expectVersion(current.version);
    if (current.legalEntityId !== fields.legalEntityId || current.currency !== fields.currency || current.kind !== fields.kind || current.payElementClass !== fields.payElementClass) fail('plan_identity_fixed');
  }
  const [row] = current
    ? await ctx.tx.update(variablePlan).set({ name: fields.name, version: current.version + 1 }).where(and(eq(variablePlan.organizationId, ctx.organization.id), eq(variablePlan.id, current.id))).returning()
    : await ctx.tx.insert(variablePlan).values({ organizationId: ctx.organization.id, ...fields }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.variable_plan.saved', subject: { kind: planKind, id: row!.id, legalEntityId: row!.legalEntityId }, changes: [{ table: variablePlan, id: row!.id, fields: [variablePlan.name] }] });
  return row!;
});

export const saveInstrument = defineCommand('compensation.savePlanInstrument', async (ctx, input: { planId: Id; instrument: Instrument }) => {
  const plan = await planOf(ctx, input.planId, true);
  await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
  if (input.instrument.to < input.instrument.from || !input.instrument.parties.length) fail('invalid_instrument', 'invalid_input');
  input.instrument.parties.forEach(required);
  const [row] = await ctx.tx.insert(planInstrument).values({ organizationId: ctx.organization.id, ...input }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.variable_plan.instrument_saved', subject: { kind: planKind, id: plan.id, legalEntityId: plan.legalEntityId }, changes: [{ table: planInstrument, id: row!.id, fields: [planInstrument.instrument] }] });
  return { id: row!.id };
});

export const classifyNature = defineCommand('compensation.classifyNature', async (ctx, input: { planId: Id; classification: Classification; on: LocalDate }) => {
  const plan = await planOf(ctx, input.planId, true);
  await covered(ctx, CLASSIFY, { personId: null, legalEntityId: plan.legalEntityId });
  const { rules } = await rulesOf(ctx, plan.legalEntityId, input.on);
  if (!rules.natures.includes(input.classification.nature)) fail('invalid_nature', 'invalid_input');
  const classifier = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? 'system';
  const [row] = await ctx.tx.insert(natureClassification).values({ organizationId: ctx.organization.id, planId: plan.id, classification: input.classification, classifier }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.variable_plan.classified', subject: { kind: planKind, id: plan.id, legalEntityId: plan.legalEntityId }, changes: [{ table: natureClassification, id: row!.id, fields: [natureClassification.classification] }] });
  return { id: row!.id };
});

function validateTerms(terms: PlanTerms, code: string): void {
  const { period, payments, shape, target, budget } = terms;
  if (period.from > period.to || !payments.length || payments.some((date, i) => i > 0 && date <= (payments[i - 1] ?? date))) fail('invalid_period', 'invalid_input');
  parseRelationshipPredicates(terms.eligibility);
  const money = (value: string) => nonnegative(value, code);
  const rate = (value: string) => {
    const parsed = Rate.parse(value);
    if (parsed.compare(Rate.zero) < 0) fail('invalid_rate', 'invalid_input');
    return parsed;
  };
  if (target?.amount !== undefined) money(target.amount);
  if (target?.percent !== undefined) rate(target.percent);
  if (budget !== undefined) money(budget);
  Object.values(target?.byGrade ?? {}).forEach(money);
  Object.values(target?.byLevel ?? {}).forEach(money);
  if (shape.kind === 'flat_amount') {
    if (shape.amount !== undefined) money(shape.amount);
    Object.values(shape.byGrade ?? {}).forEach(money);
    Object.values(shape.byLevel ?? {}).forEach(money);
  }
  if (shape.kind === 'pool_distribution') money(shape.amount);
  if (shape.kind !== 'target_x_curve') return;
  rate(shape.cap);
  const codes = new Set<string>();
  let total = Rate.zero;
  for (const measure of shape.measures) {
    if (!/^[a-z][a-z0-9_]*$/.test(measure.code) || codes.has(measure.code) || !measure.curve.length || (measure.source === 'goals' && measure.scope && measure.scope !== 'individual')) fail('invalid_measure', 'invalid_input');
    codes.add(measure.code);
    total = total.plus(rate(measure.weight));
    if (measure.gate !== undefined) rate(measure.gate);
    if (measure.fallback !== undefined) rate(measure.fallback);
    let previous: Rate | undefined;
    for (const point of measure.curve) {
      const at = rate(point.at);
      rate(point.payout);
      if (previous && at.compare(previous) <= 0) fail('invalid_curve', 'invalid_input');
      previous = at;
    }
  }
  if (!total.equals(Rate.one)) fail('invalid_weights', 'invalid_input');
}

export const publishPlanVersion = defineCommand('compensation.publishVariablePlanVersion', async (ctx, input: { planId: Id; terms: PlanTerms; instrumentId?: Id; classificationId?: Id }) => {
  const plan = await planOf(ctx, input.planId, true);
  await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
  const terms = input.terms;
  validateTerms(terms, plan.currency);
  if (plan.kind === 'commission' && terms.shape.kind !== 'imported_amount') fail('commission_must_be_imported');
  const { rules, packRelease } = await rulesOf(ctx, plan.legalEntityId, terms.period.to);
  const [instrumentRow] = input.instrumentId ? await ctx.tx.select().from(planInstrument).where(and(eq(planInstrument.organizationId, ctx.organization.id), eq(planInstrument.planId, plan.id), eq(planInstrument.id, input.instrumentId))) : [];
  const [classificationRow] = input.classificationId ? await ctx.tx.select().from(natureClassification).where(and(eq(natureClassification.organizationId, ctx.organization.id), eq(natureClassification.planId, plan.id), eq(natureClassification.id, input.classificationId))) : [];
  if ((input.instrumentId && !instrumentRow) || (input.classificationId && !classificationRow)) fail('not_found', 'not_found');
  const classification = classificationRow?.classification ?? { nature: rules.defaultNature(plan.kind) };
  const instrument = instrumentRow?.instrument ?? null;
  const review = rules.reviewPlanVersion({ kind: plan.kind, classification, instrument, ...terms.period, payments: terms.payments, categories: terms.shape.kind === 'target_x_curve' ? terms.shape.measures.flatMap(m => m.category ? [m.category] : []) : [], excludeLeavers: terms.excludeLeavers ?? false });
  if (review.errors[0]) fail(review.errors[0]);
  const payroll = payInputs();
  if (payroll.status === 'supported') {
    for (const date of terms.payments) {
      if (!(await payroll.port.classes(ctx, { legalEntityId: plan.legalEntityId, date })).includes(plan.payElementClass)) fail('pay_class_unavailable');
    }
  }
  const id = newId();
  const opened = await openCase(ctx, { requestType: PLAN_APPROVAL, subject: { kind: versionKind, id, legalEntityId: plan.legalEntityId }, revision: id, facts: { needs_payroll: plan.kind === 'profit_sharing' || classification.nature === 'unclassified' } });
  if (opened.status === 'not_coverable') fail('approval_not_coverable');
  const [row] = await ctx.tx.insert(variablePlanVersion).values({ id, organizationId: ctx.organization.id, planId: plan.id, terms, instrument, classification, packRelease, approvalCaseId: opened.caseId, warnings: review.status === 'unsupported' ? ['statutory_unsupported'] : review.warnings }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.variable_plan.version_submitted', subject: { kind: versionKind, id, legalEntityId: plan.legalEntityId }, changes: [{ table: variablePlanVersion, id, fields: [variablePlanVersion.terms, variablePlanVersion.approvalCaseId] }] });
  return row!;
});

export const saveOverride = defineCommand('compensation.saveVariableOverride', async (ctx, input: { planId: Id; relationshipId: Id; validFrom: LocalDate; validTo: LocalDate; mode: 'include' | 'exclude' | 'target'; target?: string; reason: string }) => {
  const plan = await planOf(ctx, input.planId, true);
  const subject = await employment(ctx, input.relationshipId, plan.legalEntityId);
  await covered(ctx, MANAGE, subject);
  if (input.validFrom > input.validTo || (input.mode === 'target') !== (input.target !== undefined)) fail('invalid_override', 'invalid_input');
  if (input.target !== undefined) nonnegative(input.target, plan.currency);
  const id = newId();
  const opened = await openCase(ctx, { requestType: TARGET_APPROVAL, subject: { ...subject, kind: overrideKind, id }, revision: id, facts: {} });
  if (opened.status === 'not_coverable') fail('approval_not_coverable');
  const [row] = await ctx.tx.insert(variableOverride).values({ ...input, ...subjectFields(subject), reason: required(input.reason), organizationId: ctx.organization.id, id, approvalCaseId: opened.caseId }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.variable_plan.override_submitted', subject: { kind: overrideKind, id, ...subjectFields(subject) }, changes: [{ table: variableOverride, id, fields: [variableOverride.mode, variableOverride.target] }] });
  return row!;
});

const subjectFields = (subject: { personId: Id; legalEntityId: Id; relationshipId: Id }) => ({ personId: subject.personId, legalEntityId: subject.legalEntityId, relationshipId: subject.relationshipId });

export const recordResults = defineCommand('compensation.recordVariableResults', async (ctx, input: { versionId: Id; results: readonly { measure: string; scopeRef: Id; value: string | null; source: 'manual' | 'import'; evidence: string }[] }) => {
  const version = await versionOf(ctx, input.versionId);
  const plan = await planOf(ctx, version.planId, true);
  await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
  if (!await approved(ctx, version.approvalCaseId)) fail('plan_not_approved');
  if (!input.results.length) fail('empty_results', 'invalid_input');
  const seen = new Set<string>();
  for (const result of input.results) {
    const key = `${result.measure}:${result.scopeRef}`;
    if (seen.has(key)) fail('duplicate_result', 'invalid_input');
    seen.add(key);
    const shape = version.terms.shape;
    if (shape.kind === 'imported_amount' && result.measure === 'amount' && result.source === 'import') {
      if (result.value !== null) nonnegative(result.value, plan.currency);
      await covered(ctx, MANAGE, await employment(ctx, result.scopeRef, plan.legalEntityId));
    }
    else {
      const measure = shape.kind === 'target_x_curve' ? shape.measures.find(m => m.code === result.measure) : undefined;
      if (!measure || (measure.source ?? 'manual') !== result.source) fail('invalid_measure', 'invalid_input');
      if (result.value !== null) Rate.parse(result.value);
      if (measure.scope === 'company' && result.scopeRef !== plan.legalEntityId) fail('invalid_measure', 'invalid_input');
      if (!measure.scope || measure.scope === 'individual') await covered(ctx, MANAGE, await employment(ctx, result.scopeRef, plan.legalEntityId));
    }
  }
  const rows = await ctx.tx.insert(measureResult).values(input.results.map(r => ({ ...r, evidence: required(r.evidence), organizationId: ctx.organization.id, versionId: version.id }))).returning();
  await recordAuditEvent(ctx, { action: 'compensation.variable_plan.results_recorded', subject: { kind: versionKind, id: version.id, legalEntityId: plan.legalEntityId }, changes: rows.map(row => ({ table: measureResult, id: row.id, fields: [measureResult.value, measureResult.evidence] })) });
  return rows.map(row => row.id);
});
