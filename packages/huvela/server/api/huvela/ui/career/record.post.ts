import { recordConversation, recordConversationInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: recordConversationInput, operation: recordConversation });
