import { saveAssetType, equipmentInputs } from '../../../../areas/assets';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/assets/asset-types — creates or changes an Asset Type. */
export default defineHuvelaRoute({
  permission: 'huvela.assets.configure',
  input: equipmentInputs.assetTypeInput,
  operation: saveAssetType,
});
