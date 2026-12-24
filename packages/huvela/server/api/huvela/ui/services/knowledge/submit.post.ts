import { knowledgeInputs, submitArticleForReview } from '../../../../../areas/services';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: knowledgeInputs.submit, operation: submitArticleForReview });
