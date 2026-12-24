import { screenFeed, screensInputs } from '../../../../areas/intranet';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../kernel/http';

/**
 * GET /api/huvela/ui/intranet/screen — what a Notice Screen shows. A Device holds no Host
 * Permission: the operation admits only the device principal of `intranet.notice_screen`.
 */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: screensInputs.feedQuery,
  operation: screenFeed,
});
