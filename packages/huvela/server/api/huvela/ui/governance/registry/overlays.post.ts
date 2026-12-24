import { governanceInputs, setProcessingOverlay } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/registry/overlays — records a Legal Entity's overlay of a processing activity (send `If-Match`, 0 for a new one). */
export default defineHuvelaRoute({
  permission: 'huvela.privacy.manage',
  input: governanceInputs.overlayInput,
  operation: setProcessingOverlay,
});
