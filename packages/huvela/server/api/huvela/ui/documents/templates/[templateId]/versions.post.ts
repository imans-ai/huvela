import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { documentsInputs, publishTemplateVersion } from '../../../../../../kernel/documents';

/** POST /api/huvela/ui/documents/templates/[templateId]/versions — publishes a new version (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.templates.manage',
  input: documentsInputs.publishTemplateInput,
  operation: publishTemplateVersion,
  status: 201,
});
