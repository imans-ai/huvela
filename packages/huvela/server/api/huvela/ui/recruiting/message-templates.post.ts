import { candidaciesInputs, saveMessageTemplate } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/message-templates — adds or changes a Message Template. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: candidaciesInputs.templateInput,
  operation: saveMessageTemplate,
});
