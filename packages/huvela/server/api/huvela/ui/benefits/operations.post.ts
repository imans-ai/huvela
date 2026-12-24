import { specialistInput, specialistOperation } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.benefits.manage', input: specialistInput, operation: specialistOperation });
