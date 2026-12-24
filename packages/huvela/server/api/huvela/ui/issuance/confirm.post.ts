import { z } from 'zod';
import { confirm } from '../../../../areas/issuance';
import { BUNDLE_LIMIT } from '../../../../kernel/documents';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.self.use', operation: confirm,
  input: z.object({ issuanceIds: z.array(Id.schema).min(1).max(BUNDLE_LIMIT), disputedLines: z.array(z.object({ lineId: Id.schema, account: z.string().trim().min(1).max(2000) })).max(BUNDLE_LIMIT).optional(), hash: z.string().max(64).nullish(), locale: z.string().max(30).optional(), confirmed: z.boolean() }),
});
