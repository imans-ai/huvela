import { MY_TEAM_PERMISSION, myTeamInsights, myTeamInsightsInput } from '../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: MY_TEAM_PERMISSION, input: myTeamInsightsInput, operation: myTeamInsights });
