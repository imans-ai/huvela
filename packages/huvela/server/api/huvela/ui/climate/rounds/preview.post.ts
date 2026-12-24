import { defineHuvelaRoute } from '../../../../../kernel/http';
import { previewAudience, roundsInputs } from '../../../../../areas/climate';

/** POST /api/huvela/ui/climate/rounds/preview — what opening a Round draft now would decide: coverage, Reporting Groups and the suppression forecast. Counts only. */
export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: roundsInputs.roundDraft,
  operation: previewAudience,
});
