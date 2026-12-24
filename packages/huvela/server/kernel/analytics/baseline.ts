import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { exemptFromAudit } from '../audit';
import { aggregateDecisions, cellKey, minimumOf } from '../disclosure';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand } from '../http';
import { Id, subjectKinds } from '../ids';
import { defineWorkKind, schedule } from '../scheduler';
import { listEstablishments, listLegalEntities } from '../structure';
import { LocalDate } from '../time';
import { componentFamilies } from './domain/disclose';
import type { StandardScope } from './domain/explanation';
import type { Period } from './domain/periods';
import { ANALYTICS_CAPABILITY, type EvaluateQuery, type Evaluation, type EvaluationPins, evaluateBaselinePeriod } from './evaluate';
import { logEvaluation } from './query-log';
import { registeredMetrics, registeredSpine } from './registry';
import { analyticsResultKind, storeEvaluated } from './results';
import { analyticsResult } from './schema';

export const workforceBaselineWork = defineWorkKind('analytics.workforceBaseline', z.object({ monthEnd: LocalDate.schema }));

const ROOT = { kind: 'organization' } as const;
const FLOOR = 5;
const BASELINE_SUBJECT = Id.parse('00000000-0000-4000-8000-000000000001');

interface BaselineScope {
  readonly scope: StandardScope;
  readonly parent: StandardScope | null;
  readonly family: string;
}

function scopeKey(scope: StandardScope): string {
  return JSON.stringify(scope.kind === 'organization' ? [scope.kind] : [scope.kind, scope.id]);
}

async function scopesOf(ctx: OperationContext, period: Period): Promise<BaselineScope[]> {
  const entities = await listLegalEntities(ctx, { includeInactive: true });
  const establishments = await listEstablishments(ctx, { on: period.to, includeInactive: true });
  const rows = await registeredSpine()!.rows(ctx, { period, where: sql`true`, asKnownAt: null });
  const units = new Map<string, BaselineScope>();
  for (const row of rows) {
    for (const [index, unit] of row.units.entries()) {
      const parent = row.units[index - 1];
      // A unit that moved in the month belongs to both disclosure families.
      const key = JSON.stringify([unit, parent ?? null]);
      units.set(key, { scope: { kind: 'unit', id: unit }, parent: parent ? { kind: 'unit', id: parent } : ROOT, family: 'unit' });
    }
  }
  return [
    { scope: ROOT, parent: null, family: 'root' },
    ...entities.map(({ id }): BaselineScope => ({ scope: { kind: 'legal_entity', id }, parent: ROOT, family: 'entity' })),
    ...establishments.map(({ id, legalEntityId }): BaselineScope => ({ scope: { kind: 'establishment', id }, parent: { kind: 'legal_entity', id: legalEntityId }, family: 'establishment' })),
    ...units.values(),
  ];
}

const alreadyStored = async (ctx: OperationContext, monthEnd: LocalDate): Promise<boolean> => {
  const [row] = await ctx.tx.select({ id: analyticsResult.id }).from(analyticsResult).where(and(
    eq(analyticsResult.organizationId, ctx.organization.id), eq(analyticsResult.monthEnd, monthEnd),
  ));
  return row !== undefined;
};

/** The scheduler discovers the latest closed month from the spine, including the owner's grace
 * period. It doesn't invent historical snapshots on first installation. */
export const discoverWorkforceBaseline = defineCommand('analytics.discoverWorkforceBaseline', async (ctx, _input: undefined) => {
  const monthEnd = await registeredSpine()?.closedThrough(ctx, ROOT);
  if (monthEnd && monthEnd === LocalDate.endOfMonth(monthEnd) && !await alreadyStored(ctx, monthEnd)) {
    // There is no Organization UUID in the Host. The scheduler's subject is a stable analytics
    // bookkeeping subject, local to the tenant through due_work.organization_id.
    await schedule(ctx, workforceBaselineWork, {
      subject: { kind: subjectKinds.parse(analyticsResultKind), id: BASELINE_SUBJECT },
      key: monthEnd, due: ctx.clock.now(), payload: { monthEnd },
    });
  }
  exemptFromAudit(ctx, { reason: 'month-close scheduling is kernel bookkeeping' });
});

/** Called only by the registered due-work handler. All persisted cells originate in the engine. */
export async function captureWorkforceBaseline(ctx: CommandContext, monthEnd: LocalDate): Promise<void> {
  const spine = registeredSpine();
  const closed = await spine?.closedThrough(ctx, ROOT);
  if (!spine || !closed || monthEnd > closed || monthEnd !== LocalDate.endOfMonth(monthEnd)) throw new HuvelaError('invalid_input');
  if (await alreadyStored(ctx, monthEnd)) return;
  const period = { from: LocalDate.startOfMonth(monthEnd), to: monthEnd };
  const scopes = await scopesOf(ctx, period);
  const byKey = new Map(scopes.map(({ scope }) => [scopeKey(scope), scope]));
  const metrics = registeredMetrics().flatMap((metric) => {
    const definition = metric.versions.at(-1)!;
    return metric.module === 'people' && definition.tier === 'open' ? [{ code: metric.code, definition }] : [];
  });
  if (metrics.length === 0) return;
  const queries: EvaluateQuery[] = [];
  const evaluations: Evaluation[] = [];
  const pins: (readonly EvaluationPins[])[] = [];
  for (const { code, definition } of metrics) {
    const table = new Map<string, Awaited<ReturnType<typeof evaluateBaselinePeriod>>>();
    const metricQueries: EvaluateQuery[] = [];
    for (const [key, scope] of byKey) {
      const query: EvaluateQuery = { metric: code, version: definition.version, scope, period, granularity: 'total' };
      const evaluation = await evaluateBaselinePeriod(ctx, query);
      if (evaluation.cells.some(cell => cell.provisional || cell.state === 'timeout')) throw new HuvelaError('domain_rule_violated', { message: 'The baseline month is not closed for every source' });
      table.set(key, evaluation);
      metricQueries.push(query);
    }
    const minimum = minimumOf({ family: FLOOR, caller: definition.minimumPopulation });
    const cellId = (scope: string, coordinates: Readonly<Record<string, string | null>>) => JSON.stringify([scope, cellKey(coordinates)]);
    const candidates = [...table].flatMap(([key, evaluation]) => evaluation.raw.map(cell => ({
      key: cellId(key, cell.coordinates), members: [...cell.numeratorPersons],
    })));
    const candidateIds = new Set(candidates.map(cell => cell.key));
    const families = new Map<string, { parent: string; children: string[] }>();
    for (const [key, evaluation] of table) {
      const dimensions = evaluation.explanation.dimensions.map(dimension => dimension.code);
      const local = evaluation.raw.map(cell => ({ ...cell, key: cellId(key, cell.coordinates) }));
      for (const family of componentFamilies(local, dimensions)) families.set(JSON.stringify(family), { ...family, children: [...family.children] });
    }
    for (const { scope, parent, family } of scopes) {
      if (!parent) continue;
      const key = scopeKey(scope);
      for (const cell of table.get(key)!.raw) {
        const parentId = cellId(scopeKey(parent), cell.coordinates);
        if (!candidateIds.has(parentId)) continue;
        const groupKey = JSON.stringify([parentId, family]);
        const group = families.get(groupKey) ?? { parent: parentId, children: [] };
        group.children.push(cellId(key, cell.coordinates));
        families.set(groupKey, group);
      }
    }
    const seed = definition.denominator
      ? aggregateDecisions({ minimum: { family: minimum }, cells: [...table].flatMap(([key, evaluation]) => evaluation.raw.map(cell => ({
          key: cellId(key, cell.coordinates), members: [...cell.denominatorPersons],
        }))) })
      : undefined;
    const decisions = aggregateDecisions({ minimum: { family: minimum }, cells: candidates, families: [...families.values()], seed });
    for (const query of metricQueries) {
      const key = scopeKey(query.scope);
      const computed = table.get(key)!;
      const cells = computed.cells.map((cell) => {
        const reason = decisions.get(cellId(key, cell.coordinates));
        return reason && cell.state === 'value' ? { ...cell, state: 'suppressed' as const, reason, value: null, components: null } : cell;
      });
      const evaluation = { cells, explanation: { ...computed.explanation, disclosure: { tier: 'open' as const, minimum } }, compare: null };
      queries.push(query);
      evaluations.push(evaluation);
      pins.push([computed.pins]);
      await logEvaluation(ctx, 'evaluate', query, { evaluation });
    }
  }
  await storeEvaluated(ctx, {
    kind: 'baseline', monthEnd, queries, evaluations, pins, signature: 'workforce_baseline',
    requirements: [{ capability: ANALYTICS_CAPABILITY, scope: {}, classes: ['directory', 'employment'] }],
  });
}
