import { eventsInputs, markEventHeld } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: eventsInputs.byId, operation: markEventHeld });
