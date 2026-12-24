import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { approveClauseVersion, rulesInputs } from '../../../../../../kernel/rules';

/** POST /api/huvela/ui/rules/agreements/clause-versions/approve — approves a draft Clause Version, immutable from then on (send `If-Match` with the agreement version). */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.approveInput,
  operation: approveClauseVersion,
});
