import { climatePlansInputs, planSources } from '../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: climatePlansInputs.roundId, operation: planSources });
