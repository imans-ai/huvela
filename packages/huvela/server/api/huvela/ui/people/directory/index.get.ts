import { directory, directoryInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/directory — search and browse the Directory: one card per colleague, as of today. */
export default defineHuvelaRoute({
  permission: 'huvela.directory.view',
  input: directoryInputs.directoryQuery,
  operation: directory,
});
