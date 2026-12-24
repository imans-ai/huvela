import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type Context, defineQuery } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { teamInsightsSources, teamTimeMetrics } from './ports';

export const MY_TEAM_PERMISSION = 'huvela.team.use';
export const MY_TEAM_CARD = 'insights.my-team';
export const myTeamInsightsInput = z.object({}).strict();

type Reason = 'below_exposure' | 'not_registered' | 'not_available' | 'no_observations' | 'not_shared' | 'history_incomplete';
type Tile<T>
  = | { readonly state: 'value'; readonly value: T }
    | { readonly state: 'suppressed' | 'unavailable'; readonly reason: Reason };

const value = <T>(value: T): Tile<T> => ({ state: 'value', value });
const unavailable = (reason: Reason): Tile<never> => ({ state: 'unavailable', reason });
const numberTile = (number: number | null | undefined, reason: Reason = 'no_observations'): Tile<number> =>
  number === undefined ? unavailable('not_available') : number === null ? unavailable(reason) : value(number);

const readMyTeam = defineQuery('insights.myTeamInsights', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(MY_TEAM_PERMISSION)) throw new HuvelaError('no_permission', { params: { permission: MY_TEAM_PERMISSION } });
  const { today: on } = await accessContext(ctx);
  const period = { from: LocalDate.addDays(LocalDate.addMonths(on, -12), 1), to: on };
  const sources = teamInsightsSources();
  if (!sources) throw new HuvelaError('unsupported', { message: 'No My team insights sources registered' });
  const workforce = await sources.workforce(ctx, period);
  if (workforce.current.length === 0) return { state: 'empty' as const, on, period, timeFreshness: null, tiles: {}, trend: [] };

  const extra = await sources.additional(ctx, period);
  const readTime = teamTimeMetrics();
  const time = readTime ? await readTime(ctx, period) : null;
  const turnover: Tile<number> = workforce.exits === null
    ? unavailable('not_available')
    : workforce.historyIncomplete
      ? unavailable('history_incomplete')
      : workforce.exposureYears < 10
        ? { state: 'suppressed', reason: 'below_exposure' }
        : value(workforce.exits / workforce.exposureYears);

  return {
    state: 'ready' as const,
    on,
    period,
    timeFreshness: time && { provisional: time.provisional, calculatedAt: time.calculatedAt },
    trend: workforce.trend,
    tiles: {
      headcount: value(workforce.current.map(({ kind, headcount }) => ({ kind, value: headcount }))),
      fte: value(workforce.current.map(({ kind, fte }) => ({ kind, value: fte }))),
      incoming: value(workforce.incoming),
      leaving: value(workforce.leaving),
      exits: numberTile(workforce.exits),
      turnover,
      absence_rate: time ? numberTile(time.absence_rate) : unavailable('not_registered'),
      overtime: time ? numberTile(time.overtime) : unavailable('not_registered'),
      hour_bank: numberTile(extra.hour_bank),
      vacation_risk: numberTile(extra.vacation_risk),
      open_slots: numberTile(extra.open_slots),
      time_to_fill: numberTile(extra.time_to_fill),
      engagement: numberTile(extra.engagement, 'not_shared'),
    },
  };
});

export const myTeamInsights = Object.assign((ctx: Context) => readMyTeam(ctx, {}), {
  kind: readMyTeam.kind,
  operation: readMyTeam.operation,
});
