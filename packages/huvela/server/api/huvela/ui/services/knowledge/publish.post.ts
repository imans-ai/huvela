import { knowledgeInputs, publishArticle } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: knowledgeInputs.publish, operation: publishArticle });
