import { draftOptions, relationshipsInputs } from '../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/people/relationships/options — the categories and contract types a draft may use in a Legal Entity, from the serving pack. */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: relationshipsInputs.draftOptionsQuery,
  operation: draftOptions,
});
