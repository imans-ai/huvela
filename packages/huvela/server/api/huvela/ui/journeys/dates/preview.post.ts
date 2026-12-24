import { engineInputs, previewDateChange } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/journeys/dates/preview — what moving Reference Dates would do (a dry run). */
export default defineHuvelaRoute({
  permission: 'huvela.journeys.manage',
  input: engineInputs.datePreviewInput,
  operation: previewDateChange,
});
