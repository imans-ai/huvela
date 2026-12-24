import { eventsInputs, respondToEvent } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: eventsInputs.respond, operation: respondToEvent });
