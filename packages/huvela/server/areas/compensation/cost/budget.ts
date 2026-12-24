import { and, asc, eq, ne } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import { type Resolution, defineRequestType, openCase } from '../../../kernel/approvals';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { Money, Rate } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { getJob, getPosition, getUnit, listCostCentres } from '../../org';
import { BUDGET_MANAGE, COST_VIEW, PLAN_MANAGE, PLAN_VIEW, badState, invalid, requireScope } from './access';
import { decimal } from './assumptions';
import { type PeopleCostInput, costAmount, peopleCost } from './cost';
import { type Axis, BUDGET_KINDS, monthEnd, monthOf, signedStock } from './domain/cost';
import { peopleBudgetApproved } from './ports';
import { type BudgetPlanLine, compensationPeopleBudget as budgets, compensationPeopleBudgetLine as lines, compensationPeopleBudgetVersion as versions } from './schema';

export const budgetVersionKind = defineSubjectKind('compensation_people_budget_version');
const REQUEST = 'compensation.people_budget';
const PAY = ['compensation_planning'] as const;
const SOURCES = ['entered', 'seeded', 'imported'] as const;

type Version = typeof versions.$inferSelect;
export type NewBudgetLine = Omit<BudgetPlanLine, 'id' | 'source' | 'jobId' | 'positionId'> & {
  readonly amount: string | null;
  readonly source?: BudgetPlanLine['source'];
  readonly jobId?: Id | null;
  readonly positionId?: Id | null;
};
export interface BudgetDraftInput {
  readonly versionId?: Id;
  readonly year: number;
  readonly name: string;
  readonly axis: Axis;
  readonly lines: readonly NewBudgetLine[];
}

const ofVersion = (ctx: OperationContext, id: Id) => and(eq(versions.organizationId, ctx.organization.id), eq(versions.id, id));
const ofLines = (ctx: OperationContext, id: Id) => and(eq(lines.organizationId, ctx.organization.id), eq(lines.versionId, id));
const planColumns = { id: lines.id, legalEntityId: lines.legalEntityId, keyId: lines.keyId, month: lines.month, currency: lines.currency, plannedFte: lines.plannedFte, jobId: lines.jobId, positionId: lines.positionId, kind: lines.kind, source: lines.source };

async function versionOf(ctx: OperationContext, id: Id, lock = false): Promise<Version> {
  const query = ctx.tx.select().from(versions).where(ofVersion(ctx, id));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw new HuvelaError('not_found');
  return row;
}

function title(name: string): string {
  const clean = name.trim();
  return clean.length && clean.length <= 160 ? clean : invalid('name');
}

function fteOf(value: string | null): string | null {
  if (value === null) return null;
  return decimal.test(value) ? Rate.parse(value).toDecimalString() : invalid('plannedFte');
}

async function checkedLines(ctx: OperationContext, input: BudgetDraftInput) {
  if (!input.lines.length || input.lines.length > 3000) invalid('lines');
  const checked = [];
  const entities = new Set<Id>();
  const units = new Set<string>();
  for (const line of input.lines) {
    const month = LocalDate.parse(line.month);
    if (month !== monthOf(month) || Number(month.slice(0, 4)) !== input.year) invalid('month');
    const legalEntityId = Id.parse(line.legalEntityId);
    if (!entities.has(legalEntityId)) await getLegalEntity(ctx, { id: legalEntityId });
    entities.add(legalEntityId);
    const keyId = Id.parse(line.keyId);
    const unitKey = `${keyId}:${month}`;
    if (input.axis === 'unit' && !units.has(unitKey)) await getUnit(ctx, { id: keyId, on: monthEnd(month) });
    const centreKey = `${legalEntityId}:${unitKey}`;
    if (input.axis === 'cost_centre' && !units.has(centreKey)) {
      if (!(await listCostCentres(ctx, { legalEntityId, on: monthEnd(month) })).some(centre => centre.id === keyId)) invalid('keyId');
    }
    units.add(input.axis === 'unit' ? unitKey : centreKey);
    const jobId = line.jobId ?? null;
    const positionId = line.positionId ?? null;
    if (jobId) await getJob(ctx, { id: jobId, on: monthEnd(month) });
    if (positionId) await getPosition(ctx, { id: positionId, on: monthEnd(month) });
    const source = line.source ?? 'entered';
    if (!BUDGET_KINDS.includes(line.kind) || !SOURCES.includes(source)) invalid('kind');
    const plannedFte = fteOf(line.plannedFte);
    if (line.amount === null && plannedFte === null) invalid('lines');
    if (line.amount !== null && !decimal.test(line.amount)) invalid('amount');
    const money = Money.parse(line.amount ?? '0', line.currency);
    checked.push({ legalEntityId, keyId, month, currency: money.currency.code, amount: line.amount === null ? null : costAmount(money), plannedFte, jobId, positionId, kind: line.kind, source });
  }
  return checked;
}

async function audit(ctx: CommandContext, action: string, id: Id, lineIds: readonly Id[] = [], extra: readonly AuditChange[] = []) {
  await recordAuditEvent(ctx, {
    action: `compensation.cost.${action}`, subject: { kind: budgetVersionKind, id },
    changes: [{ table: versions, id, fields: [versions.state, versions.version] }, ...lineIds.map(lineId => ({ table: lines, id: lineId, fields: [lines.plannedFte, lines.amount] })), ...extra],
  });
}

function summary(row: Version) {
  return { id: row.id, budgetId: row.budgetId, name: row.name, axis: row.axis, state: row.state, approvalCaseId: row.approvalCaseId, sourceVersionId: row.sourceVersionId, version: row.version };
}

export const saveBudgetDraft = defineCommand('compensation.saveBudgetDraft', async (ctx, input: BudgetDraftInput) => {
  await requireScope(ctx, BUDGET_MANAGE, PAY);
  if (!Number.isInteger(input.year) || input.year < 1900 || input.year > 9998) invalid('year');
  if (input.axis !== 'unit' && input.axis !== 'cost_centre') invalid('axis');
  const name = title(input.name);
  const checked = await checkedLines(ctx, input);
  const organizationId = ctx.organization.id;
  const [createdBudget] = await ctx.tx.insert(budgets).values({ organizationId, year: input.year }).onConflictDoNothing().returning({ id: budgets.id });
  const [budget] = await ctx.tx.select().from(budgets).where(and(eq(budgets.organizationId, organizationId), eq(budgets.year, input.year)));
  const budgetId = budget!.id;
  let row: Version;
  if (input.versionId) {
    const current = await versionOf(ctx, input.versionId, true);
    ctx.expectVersion(current.version);
    if (current.state !== 'draft' || current.budgetId !== budgetId || current.axis !== input.axis) badState();
    const [updated] = await ctx.tx.update(versions).set({ name, version: current.version + 1 }).where(ofVersion(ctx, current.id)).returning();
    row = updated!;
    await ctx.tx.delete(lines).where(ofLines(ctx, current.id));
  }
  else {
    const [created] = await ctx.tx.insert(versions).values({ organizationId, budgetId, name, axis: input.axis, state: 'draft' }).returning();
    row = created!;
  }
  const written = await ctx.tx.insert(lines).values(checked.map(line => ({ ...line, organizationId, versionId: row.id }))).returning({ id: lines.id });
  await audit(ctx, 'budget_draft_saved', row.id, written.map(({ id }) => id), createdBudget ? [{ table: budgets, id: createdBudget.id, fields: [budgets.year] }] : []);
  return summary(row);
});

export const saveBudgetPlanFte = defineCommand('compensation.saveBudgetPlanFte', async (ctx, input: { versionId: Id; lineId: Id; plannedFte: string } | { versionId: Id; line: Omit<NewBudgetLine, 'amount'> }) => {
  if (!ctx.can(PLAN_MANAGE)) throw new HuvelaError('no_permission');
  const version = await versionOf(ctx, input.versionId, true);
  if ('lineId' in input) {
    const [line] = await ctx.tx.select(planColumns).from(lines).where(and(ofLines(ctx, version.id), eq(lines.id, input.lineId)));
    if (!line) throw new HuvelaError('not_found');
    await requireScope(ctx, PLAN_MANAGE, [], line.legalEntityId, version.axis === 'unit' ? line.keyId : undefined);
    ctx.expectVersion(version.version);
    if (version.state !== 'draft') badState();
    const plannedFte = fteOf(input.plannedFte);
    if (plannedFte === null) invalid('plannedFte');
    await ctx.tx.update(lines).set({ plannedFte }).where(and(ofLines(ctx, version.id), eq(lines.id, line.id)));
    await ctx.tx.update(versions).set({ version: version.version + 1 }).where(ofVersion(ctx, version.id));
    await recordAuditEvent(ctx, { action: 'compensation.cost.plan_fte_saved', subject: { kind: budgetVersionKind, id: version.id, legalEntityId: line.legalEntityId }, changes: [{ table: lines, id: line.id, fields: [lines.plannedFte] }, { table: versions, id: version.id, fields: [versions.version] }] });
    return { version: version.version + 1, line: { ...line, plannedFte } };
  }
  const line = input.line;
  await requireScope(ctx, PLAN_MANAGE, [], line.legalEntityId, version.axis === 'unit' ? line.keyId : undefined);
  ctx.expectVersion(version.version);
  if (version.state !== 'draft') badState();
  const [budget] = await ctx.tx.select({ year: budgets.year }).from(budgets).where(and(eq(budgets.organizationId, ctx.organization.id), eq(budgets.id, version.budgetId)));
  const [checked] = await checkedLines(ctx, { year: budget!.year, name: version.name, axis: version.axis, lines: [{ ...line, amount: null }] });
  const [inserted] = await ctx.tx.insert(lines).values({ ...checked!, organizationId: ctx.organization.id, versionId: version.id }).returning(planColumns);
  await ctx.tx.update(versions).set({ version: version.version + 1 }).where(ofVersion(ctx, version.id));
  await recordAuditEvent(ctx, { action: 'compensation.cost.plan_fte_saved', subject: { kind: budgetVersionKind, id: version.id, legalEntityId: line.legalEntityId }, changes: [{ table: lines, id: inserted!.id, fields: [lines.plannedFte] }, { table: versions, id: version.id, fields: [versions.version] }] });
  return { version: version.version + 1, line: inserted! };
});

export const saveScenario = defineCommand('compensation.saveScenario', async (ctx, input: { versionId: Id; name: string; meritRate: string; additions?: readonly NewBudgetLine[] }) => {
  await requireScope(ctx, BUDGET_MANAGE, PAY);
  const source = await versionOf(ctx, input.versionId, true);
  ctx.expectVersion(source.version);
  const name = title(input.name);
  if (!decimal.test(input.meritRate)) invalid('meritRate');
  const multiplier = Rate.one.plus(Rate.parse(input.meritRate));
  const [budget] = await ctx.tx.select({ year: budgets.year }).from(budgets).where(and(eq(budgets.organizationId, ctx.organization.id), eq(budgets.id, source.budgetId)));
  const additions = input.additions?.length ? await checkedLines(ctx, { name, year: budget!.year, axis: source.axis, lines: input.additions }) : [];
  const sourceLines = await ctx.tx.select({ ...planColumns, amount: lines.amount }).from(lines).where(ofLines(ctx, source.id));
  const [row] = await ctx.tx.insert(versions).values({ organizationId: ctx.organization.id, budgetId: source.budgetId, axis: source.axis, name, state: 'draft', sourceVersionId: source.id, meritRate: input.meritRate }).returning();
  const copied = sourceLines.map(({ id: _id, ...line }) => ({ ...line, amount: line.amount === null || line.kind !== 'existing' ? line.amount : costAmount(Money.parse(line.amount, line.currency).times(multiplier)) }));
  const written = await ctx.tx.insert(lines).values([...copied, ...additions].map(line => ({ ...line, organizationId: ctx.organization.id, versionId: row!.id }))).returning({ id: lines.id });
  await audit(ctx, 'scenario_saved', row!.id, written.map(({ id }) => id));
  return summary(row!);
});

export const submitBudget = defineCommand('compensation.submitBudget', async (ctx, input: { versionId: Id }) => {
  await requireScope(ctx, BUDGET_MANAGE, PAY);
  const row = await versionOf(ctx, input.versionId, true);
  ctx.expectVersion(row.version);
  if (row.state !== 'draft') badState();
  const revision = `${row.id}:${row.version + 1}`;
  // The route and calendar need an entity anchor. Approval additionally checks every line's scope.
  const [anchor] = await ctx.tx.select({ id: lines.legalEntityId }).from(lines).where(ofLines(ctx, row.id)).orderBy(asc(lines.legalEntityId)).limit(1);
  if (!anchor) badState();
  const opened = await openCase(ctx, { requestType: REQUEST, subject: { kind: budgetVersionKind, id: row.id, legalEntityId: anchor.id }, revision, facts: {} });
  if (opened.status === 'not_coverable') badState();
  const [updated] = await ctx.tx.update(versions).set({ state: 'in_approval', approvalCaseId: opened.caseId, version: row.version + 1 }).where(ofVersion(ctx, row.id)).returning();
  await audit(ctx, 'budget_submitted', row.id);
  return summary(updated!);
});

async function onResolved(ctx: CommandContext, resolution: Resolution) {
  const initial = await versionOf(ctx, resolution.subject.id);
  await ctx.tx.select({ id: budgets.id }).from(budgets).where(and(eq(budgets.organizationId, ctx.organization.id), eq(budgets.id, initial.budgetId))).for('update');
  const row = await versionOf(ctx, initial.id, true);
  if (row.state !== 'in_approval' || row.approvalCaseId !== resolution.caseId) return;
  const approved = resolution.state === 'approved';
  if (approved) {
    const scope = await ctx.tx.selectDistinct({ id: lines.legalEntityId }).from(lines).where(ofLines(ctx, row.id));
    if (scope.length > 1) await requireScope(ctx, BUDGET_MANAGE, PAY);
    const old = await ctx.tx.select().from(versions).where(and(eq(versions.organizationId, ctx.organization.id), eq(versions.budgetId, row.budgetId), eq(versions.state, 'approved'), ne(versions.id, row.id))).for('update');
    for (const prior of old) {
      await ctx.tx.update(versions).set({ state: 'superseded', version: prior.version + 1 }).where(ofVersion(ctx, prior.id));
      await audit(ctx, 'budget_superseded', prior.id);
    }
  }
  await ctx.tx.update(versions).set({ state: approved ? 'approved' : 'draft', version: row.version + 1 }).where(ofVersion(ctx, row.id));
  await audit(ctx, approved ? 'budget_approved' : 'budget_returned', row.id);
  if (approved) await publish(ctx, peopleBudgetApproved, { subject: { kind: budgetVersionKind, id: row.id }, data: { budgetId: row.budgetId, versionId: row.id } });
}

export const peopleBudgetRequestType = defineRequestType({
  key: REQUEST,
  labelKey: 'huvela.compensation.cost.budget_approval',
  subjectKind: budgetVersionKind,
  facts: {},
  soleAuthority: false,
  defaultRoute: {
    stages: [{ key: 'budget_authority', label: 'huvela.compensation.cost.budget_approval', approvers: [{ kind: 'profile_holders', profile: 'administrator', dataClass: 'compensation_planning' }], quorum: { kind: 'any' }, due: { amount: 5, unit: 'business_days' } }],
    fallback: { kind: 'profile_holders', profile: 'administrator' },
    expiry: { amount: 60, unit: 'calendar_days' },
  },
  link: subject => `/huvela/compensation/budgets/${subject.id}`,
  onResolved,
});

async function planRows(ctx: OperationContext, row: Pick<Version, 'id' | 'axis'>) {
  const found = await ctx.tx.select(planColumns).from(lines).where(ofLines(ctx, row.id)).orderBy(asc(lines.month), asc(lines.id));
  const allowed = new Map<string, boolean>();
  const visible = [];
  for (const line of found) {
    const key = `${line.legalEntityId}:${row.axis === 'unit' ? line.keyId : ''}`;
    if (!allowed.has(key)) allowed.set(key, await covers(ctx, { capability: PLAN_VIEW, classes: [], scope: { legalEntityIds: [line.legalEntityId], unitIds: row.axis === 'unit' ? [line.keyId] : null } }));
    if (allowed.get(key)) visible.push(line);
  }
  return visible;
}

export const budgetPlanLines = defineQuery('compensation.budgetPlanLines', async (ctx, input: { versionId: Id }) => {
  if (!ctx.can(PLAN_VIEW)) throw new HuvelaError('no_permission');
  const row = await versionOf(ctx, input.versionId);
  const labels = new Map<string, Promise<string | null>>();
  return Promise.all((await planRows(ctx, row)).map(async (line) => {
    const key = `${line.legalEntityId}:${line.keyId}:${line.month}`;
    const on = monthEnd(line.month);
    if (!labels.has(key)) {
      labels.set(key, row.axis === 'unit'
        ? getUnit(ctx, { id: line.keyId, on }).then(unit => unit.node?.name ?? null)
        : listCostCentres(ctx, { on, legalEntityId: line.legalEntityId, includeInactive: true }).then(centres => centres.find(centre => centre.id === line.keyId)?.name ?? null));
    }
    return { ...line, groupName: await labels.get(key) ?? null };
  }));
});

export const peopleBudgets = defineQuery('compensation.peopleBudgets', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(PLAN_VIEW)) throw new HuvelaError('no_permission');
  const candidates = await ctx.tx.select({ id: versions.id, name: versions.name, axis: versions.axis, version: versions.version, state: versions.state, year: budgets.year, sourceVersionId: versions.sourceVersionId })
    .from(versions).innerJoin(budgets, and(eq(budgets.organizationId, versions.organizationId), eq(budgets.id, versions.budgetId)))
    .where(eq(versions.organizationId, ctx.organization.id)).orderBy(asc(budgets.year), asc(versions.name));
  const visible = [];
  for (const row of candidates) if ((await planRows(ctx, row)).length) visible.push(row);
  return visible;
});

interface BudgetBucket { legalEntityId: Id; keyId: Id; month: LocalDate; currency: string; lines: (BudgetPlanLine & { amount: string | null })[] }

function sumBudget(bucket: BudgetBucket): string | null {
  if (bucket.lines.some(line => line.amount === null)) return null;
  return costAmount(Money.sum(bucket.lines.map(line => Money.parse(line.amount!, bucket.currency).times(Rate.parse(line.kind === 'reduction' ? '-1' : '1'))), bucket.currency));
}

export const budgetVariance = defineQuery('compensation.budgetVariance', async (ctx, input: { versionId: Id; period: PeopleCostInput['period']; groupBy?: Axis }) => {
  await requireScope(ctx, COST_VIEW, PAY);
  const row = await versionOf(ctx, input.versionId);
  if (input.groupBy && input.groupBy !== row.axis) invalid('groupBy');
  const from = monthOf(LocalDate.parse(input.period.from));
  const to = monthEnd(LocalDate.parse(input.period.to));
  if (from > to || LocalDate.daysBetween(from, to) > 370) invalid('period');
  const found = await ctx.tx.select({ ...planColumns, amount: lines.amount }).from(lines).where(ofLines(ctx, row.id));
  const buckets = new Map<string, BudgetBucket>();
  const entities = new Set<Id>();
  for (const line of found) {
    if (line.month < from || line.month > to) continue;
    const { legalEntityId, keyId, month, currency } = line;
    const key = `${legalEntityId}:${keyId}:${month}:${currency}`;
    const bucket = buckets.get(key) ?? { legalEntityId, keyId, month, currency, lines: [] };
    bucket.lines.push(line);
    buckets.set(key, bucket);
    entities.add(legalEntityId);
  }
  const comparisons = new Map();
  for (const legalEntityId of entities) {
    const common = { population: { legalEntityId }, period: { from, to }, groupBy: row.axis };
    comparisons.set(legalEntityId, { contractual: await peopleCost(ctx, { ...common, basis: 'contractual' }), actual: await peopleCost(ctx, { ...common, basis: 'actual' }) });
  }
  return [...buckets.values()].map((bucket) => {
    const { lines: items, ...key } = bucket;
    const readings = comparisons.get(key.legalEntityId) as { contractual: Awaited<ReturnType<typeof peopleCost>>; actual: Awaited<ReturnType<typeof peopleCost>> };
    const select = (cells: typeof readings.actual) => cells.filter(cell => cell.keyId === key.keyId && cell.month === key.month);
    const money = (cells: typeof readings.actual) => {
      const matched = select(cells).filter(cell => cell.component !== 'fte' && (cell.currency === key.currency || cell.currency === null));
      return matched.length && matched.every(cell => cell.amount !== null) ? costAmount(Money.sum(matched.map(cell => Money.parse(cell.amount!, key.currency)), key.currency)) : null;
    };
    const budget = sumBudget(bucket);
    const actual = money(readings.actual);
    const contractual = money(readings.contractual);
    const delta = (value: string | null) => budget === null || value === null ? null : costAmount(Money.parse(value, key.currency).minus(Money.parse(budget, key.currency)));
    return { ...key, budget, budgetState: budget === null ? 'not_budgeted' as const : 'budgeted' as const, plannedFte: signedStock(items), actualFte: select(readings.contractual).find(cell => cell.component === 'fte')?.fte ?? null, actual, contractual, actualVariance: delta(actual), contractualVariance: delta(contractual) };
  });
});

export const budgetHeadroom = defineQuery('compensation.budgetHeadroom', async (ctx, input: { legalEntityId: Id; keyId: Id; axis: Axis; month: LocalDate; currency: string }) => {
  await requireScope(ctx, COST_VIEW, PAY);
  const month = monthOf(LocalDate.parse(input.month));
  const year = Number(month.slice(0, 4));
  const [active] = await ctx.tx.select({ id: versions.id, axis: versions.axis }).from(versions)
    .innerJoin(budgets, and(eq(budgets.organizationId, versions.organizationId), eq(budgets.id, versions.budgetId)))
    .where(and(eq(versions.organizationId, ctx.organization.id), eq(versions.state, 'approved'), eq(budgets.year, year)));
  if (!active || active.axis !== input.axis) return { status: 'no_plan' as const, amount: null, versionId: null };
  const row = (await budgetVariance(ctx, { versionId: active.id, period: { from: month, to: month } })).find(item => item.legalEntityId === input.legalEntityId && item.keyId === input.keyId && item.currency === input.currency);
  if (!row || row.budget === null) return { status: 'not_budgeted' as const, amount: null, versionId: active.id };
  if (row.contractualVariance === null) return { status: 'unavailable' as const, amount: null, versionId: active.id };
  return { status: 'advisory' as const, amount: costAmount(Money.zero(input.currency).minus(Money.parse(row.contractualVariance, input.currency))), versionId: active.id };
});
