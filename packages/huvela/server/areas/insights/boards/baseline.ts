import { populationSpine } from '../../people';
import { type EvaluateQuery, type Evaluation, type StandardScope, catalogue } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import { isDemoOrganization } from '../../../kernel/seeding';
import { LocalDate } from '../../../kernel/time';

export { workforceBaselineWork } from '../../../kernel/analytics';

export interface BaselineScope {
  readonly scope: StandardScope;
  /** Descendants are evaluated with their parent as part of the same disclosure family. */
  readonly parent: StandardScope | null;
}

/** Adapter for the trusted disclosure evaluator. It must cover the whole supplied scopes, apply the
 * caller minimum and complementary suppression jointly, and return only released evaluations. */
export type BaselineEvaluator = (ctx: OperationContext, input: {
  readonly queries: readonly { readonly query: EvaluateQuery; readonly parent: StandardScope | null }[];
  readonly minimumPopulation: 5;
}) => Promise<readonly Evaluation[]>;

/** The read-only candidate passed to the future Analytics Result writer. Never call this from a
 * route: the adapter is code wired by composition, not a caller-provided set of cells. */
export const computeWorkforceBaseline = defineQuery('insights.computeWorkforceBaseline', async (ctx, input: {
  monthEnd: LocalDate;
  scopes: readonly BaselineScope[];
  evaluateClosed: BaselineEvaluator;
}) => {
  const { monthEnd, scopes, evaluateClosed } = input;
  if (monthEnd !== LocalDate.endOfMonth(monthEnd)) throw new HuvelaError('invalid_input', { message: 'A Workforce Baseline needs a month end' });
  if (!scopes.some(({ scope, parent }) => scope.kind === 'organization' && parent === null)) {
    throw new HuvelaError('invalid_input', { message: 'A Workforce Baseline needs an Organization root' });
  }
  const period = { from: LocalDate.startOfMonth(monthEnd), to: monthEnd };
  const closed = await populationSpine.closedThrough(ctx);
  if (!closed || closed < monthEnd) return { state: 'not_closed' as const, period };
  const definitions = (await catalogue(ctx, {})).metrics.filter(metric => metric.owner === 'people' && metric.tier === 'open');
  const queries = definitions.flatMap(metric => scopes.map(({ scope, parent }) => ({
    query: { metric: metric.code, version: metric.version, period, scope, granularity: 'total' as const }, parent,
  })));
  const evaluations = await evaluateClosed(ctx, { queries, minimumPopulation: 5 });
  if (evaluations.some(item => item.cells.some(cell => cell.provisional || cell.state === 'timeout'))) return { state: 'not_closed' as const, period };
  if (evaluations.length !== queries.length || evaluations.some(item => (item.explanation.disclosure.minimum ?? 0) < 5)) {
    throw new HuvelaError('domain_rule_violated', { message: 'The baseline evaluator must return disclosed cells for every requested metric and scope' });
  }
  return { state: 'ready' as const, period, evaluations, demo: await isDemoOrganization(ctx) };
});
