import { holdRitual, holdRitualInput } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: holdRitualInput, operation: holdRitual });
