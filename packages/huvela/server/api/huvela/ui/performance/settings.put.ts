import { performanceSettingsInput, savePerformanceSettings } from '../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.configure', input: performanceSettingsInput, operation: savePerformanceSettings });
