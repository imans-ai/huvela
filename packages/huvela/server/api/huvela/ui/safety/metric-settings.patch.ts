import { metricSettingInput, saveSafetyMetric } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.configure', input: metricSettingInput, operation: saveSafetyMetric });
