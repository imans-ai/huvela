import { defineHuvelaRoute } from '../../../../kernel/http';
import { saveBankItem, surveysInputs } from '../../../../areas/climate';

/** POST /api/huvela/ui/climate/bank — adds a Question Bank item, or corrects one of the Organization's (send `If-Match`). */
export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: surveysInputs.bankItem,
  operation: saveBankItem,
});
