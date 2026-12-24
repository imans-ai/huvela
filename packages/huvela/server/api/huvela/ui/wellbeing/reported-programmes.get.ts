import { reportedProgrammes, wellbeingInputs } from '../../../../areas/wellbeing';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.wellbeing.reports', input: wellbeingInputs.empty, operation: reportedProgrammes });
