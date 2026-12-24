import { and, desc, eq, lte, gte } from 'drizzle-orm';
import { openCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { UNKNOWN, people, relationshipMatches } from '../../../kernel/people-port';
import { definePeriodOwner } from '../../../kernel/periods';
import { Money, Rate } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { goalResults } from '../reviews/ports';
import { payFacts, positionInRange } from '../structures';
import { type CalculationRow, calculate, proration, roundAward } from './domain/calculation';
import { award, awardAdjustment, awardRun, measureResult, variableOverride } from './schema';
import { MANAGE, approved, awardKind, awardOf, covered, fail, nonnegative, planOf, required, rowsOf, runKind, runOf, updateAward, updateRun, versionOf } from './store';

export const RUN_APPROVAL = 'compensation.award_run';
// Goals owns the registration. This consumer only names the stream.
export const goalResultStream = { name: 'goals.result' } as const;
export const variablePeriods = definePeriodOwner({ owner: 'compensation-variable', reopenPermission: MANAGE });

export const calculateRun = defineCommand('compensation.calculateAwardRun', async (ctx, input: { versionId: Id; installment: number }) => {
  const version = await versionOf(ctx, input.versionId);
  const plan = await planOf(ctx, version.planId, true);
  await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
  if (!await approved(ctx, version.approvalCaseId)) fail('plan_not_approved');
  const { terms } = version;
  const { period, shape } = terms;
  const payment = terms.payments[input.installment - 1];
  if (!Number.isSafeInteger(input.installment) || !payment) fail('invalid_installment', 'invalid_input');
  const [existing] = await ctx.tx.select({ id: awardRun.id }).from(awardRun).where(and(eq(awardRun.organizationId, ctx.organization.id), eq(awardRun.versionId, version.id), eq(awardRun.installment, input.installment)));
  if (existing) fail('run_exists');
  const results = await ctx.tx.select().from(measureResult).where(and(eq(measureResult.organizationId, ctx.organization.id), eq(measureResult.versionId, version.id))).orderBy(desc(measureResult.createdAt), desc(measureResult.id));
  const overrides = await ctx.tx.select().from(variableOverride).where(and(eq(variableOverride.organizationId, ctx.organization.id), eq(variableOverride.planId, plan.id), lte(variableOverride.validFrom, period.to), gte(variableOverride.validTo, period.to))).orderBy(desc(variableOverride.createdAt), desc(variableOverride.id));
  const activeOverrides = new Map<Id, typeof variableOverride.$inferSelect>();
  for (const row of overrides) {
    if (!activeOverrides.has(row.relationshipId) && await approved(ctx, row.approvalCaseId)) activeOverrides.set(row.relationshipId, row);
  }
  const facts = people(ctx);
  const base = await facts.relationshipFacts(ctx, { on: period.to, predicates: [{ kind: 'legal_entity', values: [plan.legalEntityId] }] });
  const known = new Map(base.map(row => [row.relationshipId, row]));
  const ids = new Set<Id>([...known.keys(), ...activeOverrides.keys(), ...results.filter(row => row.measure === 'amount' && shape.kind === 'imported_amount').map(row => row.scopeRef)]);
  // The beginning, month boundaries and explicitly supplied rows also cover leavers.
  if (!terms.excludeLeavers && shape.kind !== 'imported_amount') {
    for (let on = period.from; on < period.to; on = LocalDate.addMonths(on, 1)) {
      for (const row of await facts.relationshipFacts(ctx, { on, predicates: [{ kind: 'legal_entity', values: [plan.legalEntityId] }] })) {
        ids.add(row.relationshipId);
        if (!known.has(row.relationshipId)) known.set(row.relationshipId, row);
      }
    }
  }
  const selected = [];
  for (const relationshipId of ids) {
    const subject = await facts.employment(ctx, { relationshipId });
    if (!subject || subject.legalEntityId !== plan.legalEntityId || subject.start > period.to || (subject.end && subject.end < period.from)) continue;
    if (terms.excludeLeavers && subject.end && subject.end < period.to) continue;
    const on = subject.end && subject.end < period.to ? subject.end : period.to;
    const fact = (await facts.relationshipFacts(ctx, { on, relationshipIds: [relationshipId] }))[0] ?? known.get(relationshipId);
    const override = activeOverrides.get(relationshipId);
    if (override?.mode === 'exclude') continue;
    if (override?.mode !== 'include' && terms.eligibility.length && (!fact || !relationshipMatches(terms.eligibility, fact, on))) continue;
    if (shape.kind === 'imported_amount' && override?.mode !== 'include' && !results.some(result => result.measure === 'amount' && result.scopeRef === relationshipId)) continue;
    await covered(ctx, MANAGE, subject);
    selected.push({ subject, on, unitId: fact?.unitId === UNKNOWN ? null : fact?.unitId ?? null, override });
  }
  if (!selected.length) fail('empty_population');
  const usesGoals = shape.kind === 'target_x_curve' && shape.measures.some(m => m.source === 'goals');
  const goalPort = goalResults();
  const goals = usesGoals && goalPort.status === 'supported' ? await goalPort.port.goalResults(ctx, { relationshipIds: selected.map(row => row.subject.relationshipId), period }) : undefined;
  const needsPay = terms.target?.percent !== undefined || (shape.kind === 'pool_distribution' && shape.split === 'reference_pay');
  const needsGrade = Boolean(terms.target?.byGrade || (shape.kind === 'flat_amount' && shape.byGrade) || (shape.kind === 'pool_distribution' && shape.split === 'grade_points'));
  const pay = payFacts();
  const inputs = [];
  for (const { subject, on, unitId, override } of selected) {
    const resultRefs: string[] = [];
    const measureValues: Record<string, string | null> = Object.create(null) as Record<string, string | null>;
    const grade = needsGrade ? (await positionInRange(ctx, { relationshipIds: [subject.relationshipId], date: on }))[0]?.range : undefined;
    const gradeCode = grade?.status === 'found' ? grade.grade.code : undefined;
    const reference = needsPay && pay.status === 'supported' ? (await pay.port.referencePay(ctx, { relationshipIds: [subject.relationshipId], date: on, measure: 'base_only' })).get(subject.relationshipId) : undefined;
    const referencePay = reference?.status === 'known' && reference.currency === plan.currency ? reference.amount : undefined;
    const target = override?.target ?? (gradeCode && Object.hasOwn(terms.target?.byGrade ?? {}, gradeCode) ? terms.target?.byGrade?.[gradeCode] : undefined) ?? terms.target?.amount
      ?? (referencePay !== undefined && terms.target?.percent !== undefined ? Money.parse(referencePay, plan.currency).times(Rate.parse(terms.target.percent)).toDecimalString() : undefined);
    const imported = results.find(row => row.scopeRef === subject.relationshipId && row.measure === 'amount');
    if (imported) resultRefs.push(imported.id);
    if (shape.kind === 'target_x_curve') {
      for (const m of shape.measures) {
        if (m.source === 'goals') {
          const readings = goals?.get(subject.relationshipId) ?? [];
          const reading = readings.find(item => item.ref === m.code) ?? (readings.length === 1 ? readings[0] : undefined);
          if (reading) resultRefs.push(reading.ref);
          measureValues[m.code] = reading?.final && reading.attainment !== null ? Rate.fromFloat(reading.attainment, { scale: 10 }).toDecimalString() : null;
        }
        else {
          const scope = m.scope === 'company' ? plan.legalEntityId : m.scope === 'unit' ? unitId : subject.relationshipId;
          const recorded = results.find(row => row.measure === m.code && row.scopeRef === scope);
          if (recorded) {
            resultRefs.push(recorded.id);
            measureValues[m.code] = recorded.value;
          }
        }
      }
    }
    const row: CalculationRow = {
      key: subject.relationshipId,
      ...(gradeCode ? { grade: gradeCode } : {}),
      ...(gradeCode && Object.hasOwn(terms.gradePoints ?? {}, gradeCode) ? { gradePoints: terms.gradePoints?.[gradeCode] } : {}),
      ...(referencePay === undefined ? {} : { referencePay }),
      ...(target === undefined ? {} : { target }),
      imported: imported?.value ?? null,
      fraction: proration(terms.proration, period, { from: subject.start, to: subject.end ?? period.to }),
      results: measureValues,
    };
    inputs.push({ row, resultRefs, subject });
  }
  const [run] = await ctx.tx.insert(awardRun).values({ organizationId: ctx.organization.id, versionId: version.id, installment: input.installment }).returning();
  const lines = new Map(calculate(plan.currency, shape, inputs.map(item => item.row)).map(line => [line.key, line]));
  const made = await ctx.tx.insert(award).values(inputs.map(({ row, resultRefs, subject }) => {
    const line = lines.get(row.key)!;
    const amount = line.amount === null || terms.payments.length === 1
      ? line.amount
      : Money.parse(line.amount, plan.currency).allocate(terms.payments.map(() => 1))[input.installment - 1]!.toDecimalString();
    return {
      organizationId: ctx.organization.id, runId: run!.id, relationshipId: subject.relationshipId, personId: subject.personId, legalEntityId: plan.legalEntityId,
      currency: plan.currency, nature: version.classification.nature, payElementClass: plan.payElementClass, amount, payment,
      periodFrom: period.from, periodTo: period.to, missing: line.missing, snapshot: { ...row, resultRefs },
    };
  })).returning();
  const lock = usesGoals ? await variablePeriods.lock(ctx, { kind: 'award_run', from: period.from, to: LocalDate.addDays(period.to, 1), artifact: { kind: runKind, id: run!.id }, uses: [], watches: selected.map(({ subject }) => ({ stream: goalResultStream.name, subjectId: subject.relationshipId })) }) : null;
  const saved = lock ? await updateRun(ctx, run!, { periodLockId: lock.id }) : run!;
  await recordAuditEvent(ctx, { action: 'compensation.award_run.calculated', subject: { kind: runKind, id: saved.id, legalEntityId: plan.legalEntityId }, changes: [
    { table: awardRun, id: saved.id, fields: [awardRun.state, awardRun.periodLockId] },
    ...made.map(row => ({ table: award, id: row.id, fields: [award.amount, award.snapshot] })),
  ] });
  return saved;
});

export const adjustAward = defineCommand('compensation.adjustAward', async (ctx, input: { awardId: Id; amount: string | null; reason: string }) => {
  const initial = await awardOf(ctx, input.awardId);
  if (!initial.runId) fail('invalid_state');
  const run = await runOf(ctx, initial.runId, true);
  const row = await awardOf(ctx, input.awardId, true);
  await covered(ctx, MANAGE, row);
  ctx.expectVersion(row.version);
  if (run.state !== 'calculated' && run.state !== 'in_review') fail('invalid_state');
  const amount = input.amount === null ? null : roundAward(nonnegative(input.amount, row.currency)).toDecimalString();
  const reason = required(input.reason);
  const [revision] = await ctx.tx.insert(awardAdjustment).values({ organizationId: ctx.organization.id, awardId: row.id, revision: row.revision + 1, amount, reason }).returning();
  const saved = await updateAward(ctx, row, { amount, reason, decision: amount === null ? 'cancelled' : 'adjusted', missing: [], revision: row.revision + 1 });
  await updateRun(ctx, run, { state: 'in_review' });
  await recordAuditEvent(ctx, { action: 'compensation.award.adjusted', subject: { kind: awardKind, id: row.id, personId: row.personId, employmentRelationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, changes: [
    { table: awardAdjustment, id: revision!.id, fields: [awardAdjustment.amount, awardAdjustment.reason] },
    { table: award, id: row.id, fields: [award.amount, award.decision, award.revision] },
  ] });
  return saved;
});

export const submitRun = defineCommand('compensation.submitAwardRun', async (ctx, input: { runId: Id }) => {
  const run = await runOf(ctx, input.runId, true);
  ctx.expectVersion(run.version);
  if (run.state !== 'calculated' && run.state !== 'in_review') fail('invalid_state');
  const version = await versionOf(ctx, run.versionId);
  const plan = await planOf(ctx, version.planId);
  const rows = (await rowsOf(ctx, run.id)).filter(row => row.decision !== 'cancelled');
  await covered(ctx, MANAGE, { personId: null, legalEntityId: plan.legalEntityId });
  for (const row of rows) await covered(ctx, MANAGE, row);
  if (!rows.length || rows.some(row => row.amount === null || row.missing.length)) fail('unresolved_awards');
  const total = Money.sum(rows.map(row => Money.parse(row.amount ?? '0', row.currency)), plan.currency);
  const over = version.terms.budget !== undefined && total.compare(Money.parse(version.terms.budget, plan.currency)) > 0;
  const opened = await openCase(ctx, { requestType: RUN_APPROVAL, subject: { kind: runKind, id: run.id, legalEntityId: plan.legalEntityId }, revision: `${run.id}:${run.version}`, facts: { budget_exceeded: over }, excludedPersons: [...new Set(rows.map(row => row.personId))] });
  if (opened.status === 'not_coverable') fail('approval_not_coverable');
  const saved = await updateRun(ctx, run, { approvalCaseId: opened.caseId, state: 'in_approval' });
  await recordAuditEvent(ctx, { action: 'compensation.award_run.submitted', subject: { kind: runKind, id: run.id, legalEntityId: plan.legalEntityId }, changes: [{ table: awardRun, id: run.id, fields: [awardRun.state, awardRun.approvalCaseId] }] });
  return saved;
});
