import { candidaciesInputs, setTags } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/recruiting/talent/[personId]/tags — replaces the profile's tags. */
export default defineHuvelaRoute({
  permission: 'huvela.recruiting.manage',
  input: candidaciesInputs.tagsInput,
  operation: setTags,
});
