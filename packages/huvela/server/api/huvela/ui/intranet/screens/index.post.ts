import { enrolNoticeScreen, screensInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

/** POST /api/huvela/ui/intranet/screens — enrols a Notice Screen; answers its credential this once. */
export default defineHuvelaRoute({
  permission: 'huvela.intranet.configure',
  input: screensInputs.enrolInput,
  operation: enrolNoticeScreen,
  status: 201,
});
