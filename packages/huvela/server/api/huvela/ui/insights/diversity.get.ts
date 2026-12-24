import { diversityReleases, diversitySelection } from '../../../../kernel/analytics';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.insights.diversity_view', input: diversitySelection, operation: diversityReleases });
