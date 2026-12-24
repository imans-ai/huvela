/**
 * HR's Home card "Headcount": active Employment Relationships at each month end over the last
 * twelve months, with the people admin Permission. Shown only when the viewer reaches some
 * relationship in that time; an empty Organization has no card.
 */
import { defineHomeCard } from '../../../../kernel/nav';
import { headcountByMonth } from './headcount';

/** The card's id, the same on the client. */
export const HEADCOUNT_TREND_CARD = 'people.headcount-trend';

export const headcountTrendCard = defineHomeCard({
  id: HEADCOUNT_TREND_CARD,
  order: 40,
  permission: 'huvela.people.manage',
  visible: async ctx => (await headcountByMonth(ctx, {})).points.some(point => point.active > 0),
  data: async (ctx) => {
    const trend = await headcountByMonth(ctx, {});
    return { today: trend.today, points: trend.points.map(point => ({ month: point.month, on: point.on, active: point.active })) };
  },
});
