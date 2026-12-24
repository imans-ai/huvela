import { directoryInputs, directoryTypeahead } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/directory/typeahead — colleagues whose names contain every typed word, for pickers. */
export default defineHuvelaRoute({
  permission: 'huvela.directory.view',
  input: directoryInputs.typeaheadQuery,
  operation: directoryTypeahead,
});
