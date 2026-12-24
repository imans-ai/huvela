/**
 * The manager's Home card "Leaving your team" ("Notifications": a manager hears of a leaving
 * report): shown to a viewer with reports whose last day is today or ahead, within sixty days, with
 * their names and last days. It asks the group's own lens query.
 */
import { defineHomeCard } from '../../../../kernel/nav';
import { LEAVING_REPORTS_CARD } from './keys';
import { leavingReports } from './reads';

export const leavingReportsCard = defineHomeCard({
  id: LEAVING_REPORTS_CARD,
  order: 45,
  permission: 'huvela.team.use',
  visible: async ctx => (await leavingReports(ctx, {})).length > 0,
  data: async ctx => ({ reports: (await leavingReports(ctx, {})).map(report => ({ relationshipId: report.relationshipId, name: report.name, lastDay: report.lastDay })) }),
});
