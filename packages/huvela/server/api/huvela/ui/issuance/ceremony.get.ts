import { z } from 'zod';
import { ceremony } from '../../../../areas/issuance';
import { BUNDLE_LIMIT } from '../../../../kernel/documents';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.self.use', operation: ceremony,
  input: z.object({ issuanceIds: z.string().transform(s => s.split(',')).pipe(z.array(Id.schema).min(1).max(BUNDLE_LIMIT)), disputed: z.string().max(4000).transform(s => s.split(',')).pipe(z.array(Id.schema).max(BUNDLE_LIMIT)).optional(), locale: z.string().max(30).optional() })
    .transform(({ disputed, ...rest }) => ({ ...rest, disputedLines: disputed?.map(lineId => ({ lineId })) ?? [] })),
});
