import { z } from 'zod';
import { BUNDLE_LIMIT } from '../../kernel/documents';
import { Id } from '../../kernel/ids';

const worker = z.object({ code: z.string().trim().min(1).max(100), pin: z.string().regex(/^\d{6}$/), locale: z.string().max(20).optional() }).strict();
const decision = worker.extend({ issuanceId: Id.schema, hash: z.string().regex(/^[0-9a-f]{64}$/) });
const dispute = z.object({ lineId: Id.schema, account: z.string().trim().min(1).max(2000) }).strict();

export const kioskInputs = {
  worker,
  confirm: decision.extend({ confirmed: z.literal(true), disputedLines: z.array(dispute).max(BUNDLE_LIMIT).optional() }),
};
