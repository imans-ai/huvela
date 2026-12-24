import { defineHuvelaRoute } from '../../../../../kernel/http';
import { addClause, rulesInputs } from '../../../../../kernel/rules';

/** POST /api/huvela/ui/rules/agreements/clauses — adds a clause with its first version as a draft (send `If-Match` with the agreement version). */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.clauseInput,
  operation: addClause,
});
