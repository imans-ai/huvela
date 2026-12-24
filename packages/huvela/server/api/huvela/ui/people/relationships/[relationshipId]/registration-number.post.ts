import { correctRegistrationNumber, relationshipsInputs } from '../../../../../../areas/people';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/people/relationships/[relationshipId]/registration-number — corrects a Registration Number, with a reason; the pack may veto (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.registration_number.correct',
  input: relationshipsInputs.correctNumberInput,
  operation: correctRegistrationNumber,
});
