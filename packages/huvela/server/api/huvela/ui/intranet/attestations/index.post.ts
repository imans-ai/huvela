import { announcementsInputs, recordAttestation } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/attestations — records that named people were told in person. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.attest',
  input: announcementsInputs.attestInput,
  operation: recordAttestation,
  status: 201,
});
