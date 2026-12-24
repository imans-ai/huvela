import { ethicsChannel, governanceInputs } from '../../../../../areas/governance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** GET /api/huvela/ui/governance/ethics/channel — the Ethics channel as its handlers set it. */
export default defineHuvelaRoute({
  permission: 'huvela.ethics.handle',
  input: governanceInputs.nothing,
  operation: ethicsChannel,
});
