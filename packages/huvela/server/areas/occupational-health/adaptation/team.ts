import { defineQuery } from '../../../kernel/http';
import { myTeam } from '../../people';
import { restrictionsAt, teamMeasures } from './operations';

export const teamSafety = defineQuery('occupational-health.teamSafety', async (ctx, _input: Record<string, never>) => {
  const team = await myTeam(ctx, {});
  return Promise.all(team.reports.map(async ({ relationshipId, name }) => ({
    relationshipId, name,
    restrictions: await restrictionsAt(ctx, { relationshipId, date: team.on, scope: 'team' }),
    accommodations: await teamMeasures(ctx, { relationshipId }),
  })));
});
