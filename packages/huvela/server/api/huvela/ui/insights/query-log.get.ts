import { queryLogPage, queryLogPageInput } from '../../../../kernel/analytics';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.insights.audit',
  input: queryLogPageInput,
  operation: queryLogPage,
  noStore: true,
});
