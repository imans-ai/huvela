import { endRestriction, moderationInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/restrictions/[id]/end — ends a Publishing Restriction early (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderate',
  input: moderationInputs.endRestrictionInput,
  operation: endRestriction,
});
