/**
 * Composition registration of operation group `boards` of the `insights` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/insights.ts`, in the group order.
 */
import { EXECUTIVE_BOARD, EXECUTIVE_BOARD_TITLE, HR_BOARD, HR_BOARD_TITLE, INSIGHTS_PERMISSION, MY_TEAM_CARD, MY_TEAM_PERMISSION, executivePlanOverlay } from '../../areas/insights';
import { registerTeamInsightsSources, registerTeamTimeMetrics } from '../../areas/insights/boards/ports';
import { registerCapability, registerManagerExits } from '../../kernel/access';
import { registerBoard, registerProjectionOverlay } from '../../kernel/analytics';
import { type OperationContext, defineTransactionState } from '../../kernel/http';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';
import { registerWorkforceAnalytics, workforceMetricNames } from '../people/analytics';
import { ABSENCE_RATE, register as registerAbsenceMetrics, teamTime } from './metrics';
import { teamAdditional } from './team-additional';
import { teamExitPort, teamHeadcount, teamWorkforce } from './team-workforce';

const homeState = defineTransactionState('insights.teamHome', () => ({ headcount: null as Promise<number | null> | null }));
const headcountOf = (ctx: OperationContext) => (homeState.of(ctx).headcount ??= teamHeadcount(ctx));
const teamCard = defineHomeCard({
  id: MY_TEAM_CARD,
  order: 72,
  permission: MY_TEAM_PERMISSION,
  visible: async ctx => (await headcountOf(ctx)) !== null,
  data: async ctx => ({ headcount: await headcountOf(ctx) }),
});

export function register(): void {
  registerCapability(INSIGHTS_PERMISSION, { owner: 'insights', stages: ['worker'], self: 'none', manager: 'none' });
  registerWorkforceAnalytics();
  registerAbsenceMetrics();
  registerManagerExits(teamExitPort);
  registerTeamInsightsSources({ workforce: teamWorkforce, additional: teamAdditional });
  registerTeamTimeMetrics(teamTime);
  registerHomeCard(teamCard);
  registerProjectionOverlay(executivePlanOverlay);
  registerBoard({
    code: EXECUTIVE_BOARD,
    labelKey: EXECUTIVE_BOARD_TITLE,
    audience: 'executive',
    permission: INSIGHTS_PERMISSION,
    tiles: [
      { key: 'headcount', metric: 'people.headcount', labelKey: 'huvela.insights.catalogue.metrics.headcount.title', display: 'trend', months: 12, granularity: 'month' },
      { key: 'turnover_rate', metric: 'people.turnover_rate', labelKey: 'huvela.insights.boards.turnover_twelve_months', display: 'number', months: 12, granularity: 'total' },
      { key: 'cost_per_fte', metric: 'compensation.cost_per_fte', labelKey: 'huvela.compensation.analytics.cost_per_fte.label', display: 'trend', months: 12, granularity: 'month' },
    ],
  });
  registerBoard({
    code: HR_BOARD,
    labelKey: HR_BOARD_TITLE,
    audience: 'hr',
    permission: INSIGHTS_PERMISSION,
    tiles: [...workforceMetricNames.map(name => ({
      key: name,
      metric: `people.${name}`,
      labelKey: `huvela.insights.catalogue.metrics.${name}.title`,
      display: name === 'workforce' || name === 'span_of_control' ? 'table' : 'trend',
      dimensions: name === 'workforce' ? ['kind'] : name === 'span_of_control' ? ['span_size'] : [],
      months: 12,
      granularity: 'month',
    } as const)), { key: 'absence_rate', metric: ABSENCE_RATE, display: 'trend', months: 12, granularity: 'month' }],
  });
}
