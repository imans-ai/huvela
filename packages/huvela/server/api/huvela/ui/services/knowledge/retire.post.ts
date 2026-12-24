import { knowledgeInputs, retireArticle } from '../../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: knowledgeInputs.retire, operation: retireArticle });
