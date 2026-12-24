import { programmesFor, wellbeingInputs } from '../../../../areas/wellbeing';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.wellbeing.view', input: wellbeingInputs.empty, operation: programmesFor });
