import { wellbeingInputs, withdraw } from '../../../../areas/wellbeing';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.wellbeing.view', input: wellbeingInputs.programme, operation: withdraw });
