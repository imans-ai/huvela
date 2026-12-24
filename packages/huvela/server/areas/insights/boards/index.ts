import { evaluateBoard } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { type Context, defineQuery } from '../../../kernel/http';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { EXECUTIVE_BOARD_TITLE, executiveBoard } from './executive';
import { reconcileHeadcount } from './reconciliation';

export { computeWorkforceBaseline, workforceBaselineWork } from './baseline';
export { EXECUTIVE_BOARD, EXECUTIVE_BOARD_TITLE, executivePlanOverlay } from './executive';
export type { BaselineEvaluator, BaselineScope } from './baseline';
export { MY_TEAM_CARD, MY_TEAM_PERMISSION, myTeamInsights, myTeamInsightsInput } from './my-team';
export { INSIGHTS_CONFIGURE, saveSettings, settings, settingsInput } from './settings';

export const HR_BOARD = 'insights.hr';
export const INSIGHTS_PERMISSION = 'huvela.insights.view';
export const HR_BOARD_TITLE = 'huvela.insights.boards.hr';

export const landing = defineQuery('insights.landing', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(INSIGHTS_PERMISSION)) throw new HuvelaError('no_permission', { params: { permission: INSIGHTS_PERMISSION } });
  return { boards: [{ code: 'executive', labelKey: EXECUTIVE_BOARD_TITLE }, { code: 'hr', labelKey: HR_BOARD_TITLE }] };
});

const readBoard = defineQuery('insights.board', async (ctx, input: { code: string; on?: LocalDate }) => {
  const on = input.on ?? today(ctx.clock, TimeZone.utc);
  if (input.code === 'executive') return { ...await executiveBoard(ctx, on), reconciliation: null };
  if (input.code !== 'hr') throw new HuvelaError('not_found', { params: { subject: 'board' } });
  const result = await evaluateBoard(ctx, { code: HR_BOARD, on });
  return { ...result, reconciliation: await reconcileHeadcount(ctx, on), projections: [] };
});

export const board = (ctx: Context, code: string, on?: LocalDate) => readBoard(ctx, { code, on });
