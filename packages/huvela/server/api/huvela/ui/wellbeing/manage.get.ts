import { managedProgrammes, wellbeingInputs } from '../../../../areas/wellbeing';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.wellbeing.manage', input: wellbeingInputs.empty, operation: managedProgrammes });
