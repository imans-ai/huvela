import { directoryInputs, incomingColleagues } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/directory/incoming — the people about to join the viewer's team: name, Job and start date. */
export default defineHuvelaRoute({
  permission: 'huvela.directory.view',
  input: directoryInputs.incomingQuery,
  operation: incomingColleagues,
});
