import { personAvatars, personsInputs } from '../../../../areas/people';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../kernel/http';

/** The read model checks Directory publication and staff reach separately for each Person. */
export default defineHuvelaRoute({
  permission: ANY_SESSION,
  input: personsInputs.namesQuery.pick({ ids: true }),
  operation: personAvatars,
  noStore: true,
});
