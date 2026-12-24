import { indicatorSaveInput, saveIndicator } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: indicatorSaveInput, operation: saveIndicator });
