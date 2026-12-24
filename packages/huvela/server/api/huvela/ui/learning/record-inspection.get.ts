import { z } from 'zod';
import { records } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.compliance', operation: records,
  input: z.object({ recordId: Id.schema }).transform(({ recordId }) => ({ recordId, inspection: true })),
});
