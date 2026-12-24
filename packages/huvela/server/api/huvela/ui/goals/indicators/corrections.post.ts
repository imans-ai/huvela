import { correctIndicatorReading, correctionInput } from '../../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: correctionInput, operation: correctIndicatorReading, status: 201 });
