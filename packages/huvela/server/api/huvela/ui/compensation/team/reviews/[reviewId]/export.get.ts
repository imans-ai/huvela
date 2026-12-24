import { compensationReviewsInputs, exportWorksheet } from '../../../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.compensation.export',
  input: compensationReviewsInputs.worksheetQuery,
  operation: exportWorksheet,
});
