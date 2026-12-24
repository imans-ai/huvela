import { audienceInputs, searchAudiencePeople } from '../../../../kernel/audience';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/audience/people — Persons inside the author's cover whose names match, to list or exclude by name. */
export default defineHuvelaRoute({
  permission: 'huvela.audiences.use',
  input: audienceInputs.peopleQuery,
  operation: searchAudiencePeople,
});
