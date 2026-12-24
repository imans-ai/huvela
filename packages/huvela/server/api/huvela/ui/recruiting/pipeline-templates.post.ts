import { configurationInputs, savePipelineTemplate } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/pipeline-templates — creates or changes a Pipeline Template. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: configurationInputs.pipelineTemplateInput,
  operation: savePipelineTemplate,
});
