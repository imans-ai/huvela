import { createPerson, personsInputs } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';

/** POST /api/huvela/ui/people/persons — creates a Person with a civil identity and optional Identifiers (send `Idempotency-Key`). */
export default defineHuvelaRoute({
  permission: 'huvela.people.manage',
  input: personsInputs.createPersonInput,
  operation: createPerson,
  status: 201,
});
