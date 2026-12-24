import { evaluationInputs, publicationChecklists } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.recruiting.configure',
  input: evaluationInputs.nothing,
  operation: publicationChecklists,
});
