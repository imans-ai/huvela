import { governanceInputs, saveEthicsChannel } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/governance/ethics/channel — configures or changes the Ethics channel (send `If-Match`, 0 the first time). */
export default defineHuvelaRoute({
  permission: 'huvela.ethics.handle',
  input: governanceInputs.ethicsChannelInput,
  operation: saveEthicsChannel,
});
