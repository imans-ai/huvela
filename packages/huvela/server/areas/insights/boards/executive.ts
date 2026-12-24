import { type BoardResult, type Projection, type ProjectionMethod, type ProjectionOverlayRegistration, evaluateBoard, project } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import { Rate } from '../../../kernel/quantities';
import { LocalDate } from '../../../kernel/time';
import { PLAN_VIEW, WORKFORCE_VIEW, workforceBridge } from '../workforce';

export const EXECUTIVE_BOARD = 'insights.executive';
export const EXECUTIVE_BOARD_TITLE = 'huvela.insights.boards.executive';
const planCode = 'insights.approved_plan';

/** The People Budget expresses planned hires in FTE. Never convert that stock into headcount. */
export const executivePlanOverlay: ProjectionOverlayRegistration = {
  code: planCode,
  metric: 'people.fte',
  async read(ctx, { scope, months }) {
    const points = new Map<LocalDate, number>();
    if (!ctx.can(PLAN_VIEW) || !ctx.can(WORKFORCE_VIEW)) return points;
    try {
      for (const { from } of months) {
        const bridge = await workforceBridge(ctx, { month: from, scope });
        const values = bridge.rows.flatMap(row => row.plan === null ? [] : [Rate.parse(row.plan)]);
        if (values.length) points.set(from, Number(values.reduce((sum, value) => sum.plus(value), Rate.zero).toDecimalString()));
      }
    }
    catch (error) {
      if (!HuvelaError.is(error, 'no_access') && !HuvelaError.is(error, 'no_permission')) throw error;
    }
    return points;
  },
};

export async function executiveBoard(ctx: OperationContext, on: LocalDate): Promise<BoardResult & { projections: readonly Projection[] }> {
  const result = await evaluateBoard(ctx, { code: EXECUTIVE_BOARD, on });
  const closedOn = LocalDate.addDays(LocalDate.startOfMonth(on), -1);
  const cost = await evaluateBoard(ctx, { code: 'compensation.cost', on: closedOn });
  const projections: Projection[] = [];
  const add = async (metric: string, method: ProjectionMethod, overlays?: readonly string[]) => {
    try {
      projections.push(await project(ctx, { metric, scope: result.scope, period: { from: on, to: on }, granularity: 'month' }, method, overlays));
    }
    catch (error) {
      if (!HuvelaError.is(error, 'no_access') && !HuvelaError.is(error, 'unsupported')) throw error;
    }
  };
  await add('people.headcount', 'recorded_future', ['analytics.attrition_assumption']);
  await add('people.fte', 'recorded_future', [planCode]);
  await add('people.headcount', 'same_period_last_year');
  await add('insights.absence_rate', 'run_rate');
  return { ...result, projections, tiles: [...result.tiles, ...cost.tiles] };
}
