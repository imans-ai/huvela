import { announcementsInputs, withdrawAttestation } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/attestations/[id]/withdraw — whoever recorded it withdraws an Attestation (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.attest',
  input: announcementsInputs.withdrawAttestationInput,
  operation: withdrawAttestation,
});
