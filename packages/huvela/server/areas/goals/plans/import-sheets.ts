/** Goal definitions use stable external keys, never titles (Import). */
import { and, eq, max, sql } from 'drizzle-orm';
import { authorize } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type RowPlan, type SheetColumn, type SheetDefinition, type StagedRow, commandStep, planRows as stageRows } from '../../../kernel/import';
import { people } from '../../../kernel/people-port';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { unitTree } from '../../org';
import { relationshipByNumber } from '../../people';
import { activeLinks, link, unlink } from '../alignment/links';
import { cycleToday, requireCycle } from '../cycles/cycles';
import { GOALS_MANAGE, GOALS_USE, goalKind, refuse, requirePermission } from '../cycles/kinds';
import { type GoalOwner, checkOwnerInScope, hasPerformanceTrait } from '../cycles/scope';
import { goalsCycle } from '../cycles/schema';
import { goalsIndicator } from '../indicators/schema';
import { grantCovers } from './authority';
import { snapshotOf } from './definitions';
import type { DefinitionInput, KeyResultInput } from './domain/definition';
import { AMBITIONS, BINDING_MODES, BOUNDS, DIRECTIONS, KEY_RESULT_KINDS, OBSERVATION_CADENCES, OWNER_KINDS, VISIBILITIES } from './domain/model';
import { type DraftGoalInput, type GoalRow, checkedDefinition, findGoal, lineValues, ownerFactsOf, subjectOf, writeCancellation, writeDraft, writeEdit } from './goals';
import { goalsGoal, goalsKeyResult, goalsPlan } from './schema';
import { lockPlan, submitPlan } from './plan-lifecycle';
import { lockSourceGraph, validateSources } from './sources';
import { visibleGoals } from './visibility';

const GOALS = 'goals.goals';
const LINES = 'goals.key_results';
const COPY = 'huvela.goals_templates.import';
const value = (row: StagedRow, code: string) => String(row.values[code] ?? '').trim();
const nullable = (row: StagedRow, code: string) => value(row, code) || null;
const subject = (row: GoalRow) => ({ personId: row.ownerPersonId, legalEntityId: row.ownerLegalEntityId });
const issue = (column: string, code: string): RowPlan => ({ issues: [{ column, code: `${COPY}.issues.${code}`, severity: 'error' }] });

function column(code: string, type: SheetColumn['type'] = 'text', options?: readonly string[], required = false, dataClass: SheetColumn['dataClass'] = 'performance'): SheetColumn {
  return { code, type, options, required, dataClass, headerKey: `${COPY}.columns.${code}` };
}

function date(row: StagedRow, code: string) {
  const given = nullable(row, code);
  return given ? LocalDate.parse(given) : null;
}

function byCode(ctx: OperationContext, code: string) {
  return ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.code, code))).then(([row]) => row);
}

async function manageOwner(ctx: OperationContext, owner: GoalOwner) {
  requirePermission(ctx, GOALS_MANAGE);
  const facts = await ownerFactsOf(ctx, owner);
  if (facts.kind === 'relationship') {
    await authorize(ctx, { capability: GOALS_MANAGE, subject: { personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId }, classes: ['performance'] });
  }
  else if (!(await grantCovers(ctx, GOALS_MANAGE, facts.unitId))) throw refuse('no_access', 'not_your_goal');
  return facts;
}

const ownerOf = (row: GoalRow): GoalOwner => row.ownerKind === 'relationship'
  ? { kind: 'relationship', relationshipId: row.ownerRelationshipId! }
  : row.ownerKind === 'org_unit' ? { kind: 'org_unit', unitId: row.ownerUnitId! } : { kind: 'organization' };

async function importCycle(ctx: OperationContext, id: Id, lock = false) {
  const cycle = await requireCycle(ctx, id, { lock });
  if (cycle.state === 'closed' || !LocalDate.isBefore(cycleToday(ctx, cycle), cycle.planLockOn)) throw refuse('domain_rule_violated', 'import_plan_locked');
  return cycle;
}

async function employmentKey(ctx: OperationContext, key: string): Promise<Id | null> {
  const [taxId, registration, extra] = key.split('/').map(part => part.trim());
  if (!taxId || !registration || extra !== undefined) return null;
  const normalize = (text: string) => text.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  const entity = (await listLegalEntities(ctx, { includeInactive: true })).find(item => normalize(item.taxId) === normalize(taxId));
  if (!entity) return null;
  return (await relationshipByNumber(ctx, { legalEntityId: entity.id, registrationNumber: registration, reader: 'organization' }))?.id ?? null;
}

async function ownerFrom(ctx: OperationContext, row: StagedRow, on: LocalDate): Promise<GoalOwner | null> {
  const kind = value(row, 'owner_kind');
  const key = value(row, 'owner_key');
  if (kind === 'organization') return { kind };
  if (kind === 'relationship') {
    const relationshipId = await employmentKey(ctx, key);
    return relationshipId ? { kind, relationshipId } : null;
  }
  if (kind !== 'org_unit') return null;
  // The Org module exposes structural unit ids and a named tree, not a unit code.
  const units = (await unitTree(ctx, { on })).units;
  const path = (unit: (typeof units)[number]): string => {
    const parent = units.find(candidate => candidate.id === unit.parentId);
    return parent ? `${path(parent)}/${unit.name}` : unit.name;
  };
  const matched = units.filter(unit => unit.id === key || path(unit) === key);
  return matched.length === 1 ? { kind, unitId: matched[0]!.id } : null;
}

async function mustManageGoal(ctx: OperationContext, row: GoalRow) {
  if (row.visibility === 'confidential' || row.state === 'cancelled' || row.state === 'closed') throw refuse('domain_rule_violated', 'import_goal_unavailable');
  return manageOwner(ctx, ownerOf(row));
}

async function importTarget(ctx: OperationContext, code: string) {
  const target = await byCode(ctx, code);
  if (target && target.visibility !== 'confidential' && target.state !== 'cancelled'
    && (await visibleGoals(ctx, { kind: 'goal', goalId: target.id })).length > 0) return target;
  return null;
}

const goalColumns = [
  column('code', 'text', undefined, true, null), column('cycle_code', 'text', undefined, true, null), column('owner_kind', 'option', OWNER_KINDS, true, null),
  column('owner_key', 'text', undefined, false, 'employment'), column('accountable', 'text', undefined, false, 'employment'), column('title', 'text', undefined, true),
  column('description'), column('ambition', 'option', AMBITIONS), column('starts_on', 'date'), column('due_on', 'date'), column('weight', 'decimal'),
  column('visibility', 'option', VISIBILITIES), column('primary_goal_code'),
];

interface SaveImportedGoal extends DraftGoalInput {
  readonly code: string;
  readonly importRunId: Id;
  readonly id?: Id;
  readonly primaryGoalId?: Id;
}

const saveImportedGoal = defineCommand('goals.importGoal', async (ctx, input: SaveImportedGoal) => {
  await lockSourceGraph(ctx);
  const current = input.id ? await findGoal(ctx, input.id) : undefined;
  if (input.id && (!current || current.code !== input.code)) throw refuse('domain_rule_violated', 'import_goal_unavailable');
  if (current) await lockPlan(ctx, current.planId);
  await importCycle(ctx, input.cycleId);
  await manageOwner(ctx, input.owner);
  if (!current && await byCode(ctx, input.code)) throw refuse('invalid_input', 'import_code_taken');
  const row = current
    ? (await writeEdit(ctx, {
        goalId: current.id,
        definition: { ...input.definition, keyResults: (await snapshotOf(ctx, current)).keyResults },
      }, { origin: { importRunId: input.importRunId } })).row
    : await writeDraft(ctx, input, { as: 'steward' });
  if (!input.primaryGoalId) return row;
  const existing = (await activeLinks(ctx)).find(item => item.primary && item.sourceGoalId === row.id);
  if (existing?.targetGoalId === input.primaryGoalId) return row;
  if (existing) await unlink(ctx, { linkId: existing.id, reason: 'Import updated the primary contribution' });
  const linked = await link(ctx, { goalId: row.id, targetGoalId: input.primaryGoalId, kind: 'contributes_to', primary: true });
  return { ...row, version: linked.version };
});

const undoGoal = defineCommand('goals.undoImportedGoal', async (ctx, input: { id: Id; runId: Id }) => {
  await lockSourceGraph(ctx);
  const row = await findGoal(ctx, input.id);
  if (!row || row.importRunId !== input.runId || row.state !== 'draft') throw new HuvelaError('version_conflict');
  await mustManageGoal(ctx, row);
  await writeCancellation(ctx, { goalId: row.id, reason: 'Import run reverted' });
  await ctx.tx.update(goalsGoal).set({ code: null }).where(eq(goalsGoal.id, row.id));
});

const goalSheet: SheetDefinition = {
  code: GOALS, module: 'goals', labelKey: `${COPY}.goals`, columns: goalColumns, matchKeys: ['code'], modes: ['initial_load', 'changes'],
  jobPermissions: [GOALS_USE, GOALS_MANAGE],
  async plan(ctx, rows, context) {
    requirePermission(ctx, GOALS_MANAGE);
    return stageRows(rows, async (row) => {
      const [cycleRow] = await ctx.tx.select().from(goalsCycle).where(and(eq(goalsCycle.organizationId, ctx.organization.id), eq(goalsCycle.code, value(row, 'cycle_code'))));
      if (!cycleRow) return issue('cycle_code', 'cycle_unknown');
      const cycle = await importCycle(ctx, cycleRow.id);
      const on = LocalDate.min(LocalDate.max(cycleToday(ctx, cycle), cycle.startsOn), cycle.endsOn);
      const owner = await ownerFrom(ctx, row, on);
      if (!owner) return issue('owner_key', 'owner_unknown');
      const facts = await manageOwner(ctx, owner);
      await checkOwnerInScope(ctx, cycle, owner, on);
      if (owner.kind === 'relationship' && !(await hasPerformanceTrait(ctx, owner.relationshipId, on))) return issue('owner_key', 'owner_unknown');
      const rawAccountable = value(row, 'accountable');
      const accountable = rawAccountable
        ? (Id.is(rawAccountable) ? rawAccountable : await employmentKey(ctx, rawAccountable))
        : owner.kind === 'org_unit' ? await people(ctx).unitHead(ctx, { unitId: owner.unitId, on }) : null;
      if (owner.kind !== 'relationship' && (!accountable || !(await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [accountable] })).length)) return issue('accountable', 'accountable_invalid');
      if (owner.kind === 'relationship' && rawAccountable) return issue('accountable', 'accountable_invalid');
      const visibility = nullable(row, 'visibility') as DraftGoalInput['visibility'];
      if (visibility === 'confidential') return issue('visibility', 'confidential_unavailable');
      const definition = checkedDefinition({ title: value(row, 'title'), description: nullable(row, 'description'), ambition: nullable(row, 'ambition') as DefinitionInput['ambition'], startsOn: date(row, 'starts_on'), dueOn: date(row, 'due_on'), weight: nullable(row, 'weight') }, cycle);
      const targetCode = nullable(row, 'primary_goal_code');
      const target = targetCode ? await importTarget(ctx, targetCode) : null;
      if (targetCode && !target) return issue('primary_goal_code', 'target_unknown');
      const code = value(row, 'code');
      const existing = await byCode(ctx, code);
      const input = { code, cycleId: cycle.id, owner, definition, visibility, accountableRelationshipId: accountable, primaryGoalId: target?.id, importRunId: context.runId };
      const subject = { personId: facts.personId, legalEntityId: facts.legalEntityId };
      if (!existing) return { action: 'create', subject, step: commandStep(saveImportedGoal, input, { created: saved => ({ kind: goalKind, id: saved.id, version: saved.version }) }) };
      await mustManageGoal(ctx, existing);
      if (existing.cycleId !== cycle.id || JSON.stringify(owner) !== JSON.stringify(ownerOf(existing)) || accountable !== existing.accountableRelationshipId || (visibility && visibility !== existing.visibility)) return issue('code', 'owner_immutable');
      const ref = { kind: goalKind, id: existing.id, version: existing.version };
      const fields = [['title', 'title'], ['description', 'description'], ['ambition', 'ambition'], ['startsOn', 'starts_on'], ['dueOn', 'due_on'], ['weight', 'weight']] as const;
      const changes = fields.filter(([key]) => existing[key] !== definition[key]).map(([key, column]) => ({ column, from: existing[key], to: definition[key] }));
      const primary = target ? (await activeLinks(ctx)).find(item => item.primary && item.sourceGoalId === existing.id) : null;
      if (!changes.length && (!target || target.id === primary?.targetGoalId)) return { action: 'unchanged', ref, subject };
      return { action: 'update', ref, subject, changes, step: commandStep(saveImportedGoal, { ...input, id: existing.id }, { options: { expectedVersion: existing.version } }) };
    });
  },
  undo: (record, context) => commandStep(undoGoal, { id: record.id, runId: context.runId }),
};

const lineColumns = [
  column('goal_code', 'text', undefined, true, null), column('line_code', 'text', undefined, true, null), column('title', 'text', undefined, true),
  column('kind', 'option', KEY_RESULT_KINDS, true), column('direction', 'option', DIRECTIONS), column('unit'), column('currency'),
  column('start_value', 'decimal'), column('target', 'decimal'), column('bound', 'option', BOUNDS), column('lower', 'decimal'), column('upper', 'decimal'),
  column('observation_cadence', 'option', OBSERVATION_CADENCES), column('weight', 'decimal'), column('source', 'option', ['update', 'indicator', 'goal']),
  column('indicator_code'), column('binding_mode', 'option', BINDING_MODES), column('source_goal_code'), column('reporter', 'text', undefined, false, 'employment'), column('milestones'),
];

const keyResultKind = 'goal_key_result';
type LineRow = typeof goalsKeyResult.$inferSelect;

const saveLine = defineCommand('goals.importKeyResult', async (ctx, input: { goalId: Id; code: string; line: KeyResultInput; reporterId: Id | null; runId: Id; id?: Id }) => {
  await lockSourceGraph(ctx);
  const row = await findGoal(ctx, input.goalId);
  if (!row || row.state !== 'draft') throw refuse('domain_rule_violated', 'import_goal_unavailable');
  await mustManageGoal(ctx, row);
  if ((await lockPlan(ctx, row.planId)).state === 'submitted') throw refuse('domain_rule_violated', 'plan_under_review');
  const cycle = await importCycle(ctx, row.cycleId, true);
  const current = await snapshotOf(ctx, row);
  const keyResults = current.keyResults.filter(line => line.id !== input.id);
  const definition = checkedDefinition({ ...current, keyResults: [...keyResults, input.line] }, cycle, true);
  await validateSources(ctx, row, definition, cycleToday(ctx, cycle));
  const [reporter] = input.reporterId ? await people(ctx).relationshipFacts(ctx, { on: cycleToday(ctx, cycle), relationshipIds: [input.reporterId] }) : [];
  if (input.reporterId && (!reporter || (row.ownerKind === 'relationship' && !await hasPerformanceTrait(ctx, input.reporterId, cycleToday(ctx, cycle))))) throw refuse('invalid_input', 'relationship_not_in_force');
  const fields = { reporterRelationshipId: input.reporterId, reporterPersonId: reporter?.personId ?? null, reporterSince: reporter ? cycleToday(ctx, cycle) : null };
  let saved: LineRow;
  if (input.id) {
    const [previous] = await ctx.tx.select().from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, row.id), eq(goalsKeyResult.id, input.id))).for('update');
    if (!previous || previous.code !== input.code) throw new HuvelaError('version_conflict');
    ctx.expectVersion(previous.version);
    const [updated] = await ctx.tx.update(goalsKeyResult).set({ ...lineValues(definition.keyResults.at(-1)!, previous.position), ...fields, version: previous.version + 1 }).where(eq(goalsKeyResult.id, previous.id)).returning();
    saved = updated!;
  }
  else {
    const [last] = await ctx.tx.select({ position: max(goalsKeyResult.position) }).from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, row.id)));
    const [added] = await ctx.tx.insert(goalsKeyResult).values({ ...lineValues(definition.keyResults.at(-1)!, (last?.position ?? -1) + 1), ...fields, organizationId: ctx.organization.id, goalId: row.id, code: input.code }).returning();
    saved = added!;
  }
  if (row.importRunId !== input.runId) await ctx.tx.update(goalsGoal).set({ version: sql`${goalsGoal.version} + 1` }).where(eq(goalsGoal.id, row.id));
  await recordAuditEvent(ctx, { action: 'goals.key_result.imported', subject: subjectOf(row), changes: [{ table: goalsKeyResult, id: saved.id, fields: [goalsKeyResult.code, goalsKeyResult.title, goalsKeyResult.kind, goalsKeyResult.reporterRelationshipId] }] });
  return saved;
});

const undoLine = defineCommand('goals.undoImportedKeyResult', async (ctx, input: { id: Id; runId: Id }) => {
  await lockSourceGraph(ctx);
  const [line] = await ctx.tx.select().from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.id, input.id))).for('update');
  if (!line) throw new HuvelaError('version_conflict');
  ctx.expectVersion(line.version);
  const row = await findGoal(ctx, line.goalId);
  if (!row || row.state !== 'draft' || (await lockPlan(ctx, row.planId)).state === 'submitted') throw new HuvelaError('version_conflict');
  await mustManageGoal(ctx, row);
  if ((await activeLinks(ctx)).some(item => item.targetKeyResultId === line.id)) throw new HuvelaError('version_conflict');
  await ctx.tx.delete(goalsKeyResult).where(eq(goalsKeyResult.id, line.id));
  if (row.importRunId !== input.runId) await ctx.tx.update(goalsGoal).set({ version: sql`${goalsGoal.version} + 1` }).where(eq(goalsGoal.id, row.id));
  await recordAuditEvent(ctx, { action: 'goals.key_result.import_reverted', subject: subjectOf(row), changes: [{ table: goalsKeyResult, id: line.id, fields: [goalsKeyResult.code] }] });
});

const lineSheet: SheetDefinition = {
  code: LINES, module: 'goals', labelKey: `${COPY}.key_results`, columns: lineColumns, matchKeys: ['goal_code', 'line_code'], dependsOn: [GOALS], modes: ['initial_load', 'changes'],
  jobPermissions: [GOALS_USE, GOALS_MANAGE],
  async plan(ctx, rows, context) {
    requirePermission(ctx, GOALS_MANAGE);
    return stageRows(rows, async (row) => {
      const goalCode = value(row, 'goal_code');
      const parent = await byCode(ctx, goalCode);
      const dependent = context.fromRun(GOALS, { code: goalCode });
      if (!parent && dependent !== 'pending') return issue('goal_code', 'goal_unknown');
      if (parent) {
        if (parent.state !== 'draft') return issue('goal_code', 'goal_unavailable');
        await mustManageGoal(ctx, parent);
        await importCycle(ctx, parent.cycleId);
        const [plan] = await ctx.tx.select({ state: goalsPlan.state }).from(goalsPlan).where(eq(goalsPlan.id, parent.planId));
        if (plan?.state === 'submitted') return issue('goal_code', 'goal_unavailable');
      }
      const sourceCode = nullable(row, 'source_goal_code');
      const source = sourceCode ? await importTarget(ctx, sourceCode) : null;
      if (sourceCode && !source) return issue('source_goal_code', 'target_unknown');
      const indicator = nullable(row, 'indicator_code');
      const [binding] = indicator ? await ctx.tx.select({ id: goalsIndicator.id }).from(goalsIndicator).where(and(eq(goalsIndicator.organizationId, ctx.organization.id), eq(goalsIndicator.code, indicator))) : [];
      if (indicator && !binding) return issue('indicator_code', 'target_unknown');
      const reporter = nullable(row, 'reporter');
      const reporterId = reporter ? (Id.is(reporter) ? reporter : await employmentKey(ctx, reporter)) : null;
      if (reporter && !reporterId) return issue('reporter', 'owner_unknown');
      const code = value(row, 'line_code');
      const line: KeyResultInput = {
        title: value(row, 'title'), kind: value(row, 'kind') as KeyResultInput['kind'], direction: nullable(row, 'direction') as KeyResultInput['direction'],
        unitLabel: nullable(row, 'unit'), currency: nullable(row, 'currency'), startValue: nullable(row, 'start_value'), targetValue: nullable(row, 'target'),
        bound: nullable(row, 'bound') as KeyResultInput['bound'], lowerValue: nullable(row, 'lower'), upperValue: nullable(row, 'upper'),
        observationCadence: nullable(row, 'observation_cadence') as KeyResultInput['observationCadence'], weight: nullable(row, 'weight'),
        source: nullable(row, 'source') as KeyResultInput['source'], indicatorId: binding?.id, bindingMode: nullable(row, 'binding_mode') as KeyResultInput['bindingMode'], sourceGoalId: source?.id,
        milestones: nullable(row, 'milestones')?.split('|').map(title => ({ title: title.trim() })),
      };
      const draft = checkedDefinition({ title: 'Import', keyResults: [line] }, { startsOn: context.cutoverDate, endsOn: context.cutoverDate });
      if (parent) await validateSources(ctx, parent, draft, context.cutoverDate);
      const [existing] = parent ? await ctx.tx.select().from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, parent.id), eq(goalsKeyResult.code, code))) : [];
      const input = { goalId: parent?.id ?? context.runId, code, line, reporterId, runId: context.runId };
      const visibleSubject = parent ? subject(parent) : context.subjectFromRun?.(GOALS, { code: goalCode });
      if (!existing) return { action: 'create', subject: visibleSubject, step: commandStep(saveLine, input, { created: saved => ({ kind: keyResultKind, id: saved.id, version: saved.version }) }) };
      const proposed = lineValues(draft.keyResults[0]!, existing.position);
      const same = Object.entries(proposed).every(([key, amount]) => key === 'milestones'
        ? JSON.stringify(proposed.milestones.map(({ title }) => title)) === JSON.stringify(existing.milestones.map(({ title }) => title))
        : JSON.stringify(existing[key as keyof LineRow]) === JSON.stringify(amount));
      const ref = { kind: keyResultKind, id: existing.id, version: existing.version };
      if (same && existing.reporterRelationshipId === reporterId) return { action: 'unchanged', ref, subject: visibleSubject };
      return { action: 'update', ref, subject: visibleSubject, changes: existing.title === proposed.title ? [] : [{ column: 'title', from: existing.title, to: proposed.title }], step: commandStep(saveLine, { ...input, id: existing.id }, { options: { expectedVersion: existing.version } }) };
    });
  },
  undo: (record, context) => commandStep(undoLine, { id: record.id, runId: context.runId }),
};

export const goalImportSheets = [goalSheet, lineSheet] as const;

/** Activate the imported draft plans where the cycle requires no approval, through normal submission. */
export const activateImportedPlans = defineCommand('goals.activateImportedPlans', async (ctx, input: { runId: Id }) => {
  requirePermission(ctx, GOALS_MANAGE);
  await lockSourceGraph(ctx);
  const rows = await ctx.tx.select().from(goalsGoal).where(and(
    eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.importRunId, input.runId), eq(goalsGoal.state, 'draft'),
  ));
  const plans = new Map<Id, number>();
  for (const row of rows) {
    const cycle = await importCycle(ctx, row.cycleId);
    if (cycle.settings.approval !== 'none') continue;
    await mustManageGoal(ctx, row);
    if (!plans.has(row.planId)) plans.set(row.planId, (await lockPlan(ctx, row.planId)).version);
  }
  if (!plans.size) throw refuse('domain_rule_violated', 'plan_empty');
  for (const [planId, expectedVersion] of plans) await submitPlan(ctx, { planId }, { expectedVersion });
  return [...plans.keys()];
});
