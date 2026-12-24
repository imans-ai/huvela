import { assetTypes, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** GET /api/huvela/ui/assets/asset-types — the Asset Types, for pickers and requests. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.request',
  input: equipmentInputs.assetTypesQuery,
  operation: assetTypes,
});
