import { announcementsInputs, disputeAttestation } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/attestations/[id]/dispute — the person disputes an Attestation about them (send If-Match). */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: announcementsInputs.disputeInput,
  operation: disputeAttestation,
});
