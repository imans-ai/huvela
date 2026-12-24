import { ruleInput, saveRule } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.configure', operation: saveRule, input: ruleInput });
