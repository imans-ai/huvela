import { mentoringProgrammeInput, saveProgramme } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.manage', input: mentoringProgrammeInput, operation: saveProgramme });
