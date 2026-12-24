import { chainsInputs, formerWorkers } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/former-workers — among some Persons, those whose every relationship has ended (rehire detection). */
export default defineHuvelaRoute({
  permission: 'huvela.people.view',
  input: chainsInputs.formerWorkersInput,
  operation: formerWorkers,
});
