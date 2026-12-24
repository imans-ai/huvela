import { knowledgeInputs, publishedArticles } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: knowledgeInputs.published, operation: publishedArticles });
