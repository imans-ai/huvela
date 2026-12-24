import { confirmOnBehalf } from '../../../../areas/issuance';
import { documentsInputs } from '../../../../kernel/documents';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.issuance.confirm_on_behalf', operation: confirmOnBehalf,
  input: documentsInputs.onBehalfInput.transform(({ acceptanceId, ...input }) => ({ ...input, issuanceId: acceptanceId })),
});
