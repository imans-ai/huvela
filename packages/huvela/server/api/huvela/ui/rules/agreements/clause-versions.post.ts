import { defineHuvelaRoute } from '../../../../../kernel/http';
import { draftClauseVersion, rulesInputs } from '../../../../../kernel/rules';

/** POST /api/huvela/ui/rules/agreements/clause-versions — writes a clause's next version as a draft (send `If-Match` with the agreement version). */
export default defineHuvelaRoute({
  permission: 'huvela.agreements.manage',
  input: rulesInputs.clauseVersionInput,
  operation: draftClauseVersion,
});
