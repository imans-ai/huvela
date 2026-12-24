import { recordIndicatorReading, recordInput } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: recordInput, operation: recordIndicatorReading, status: 201 });
