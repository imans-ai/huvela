import { z } from 'zod';
import { intakeProviderInvoice } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { UPLOAD_LIMITS } from '../../../../kernel/import';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.benefits.manage',
  input: z.strictObject({
    providerId: Id.schema,
    legalEntityId: Id.schema,
    reference: z.string().max(100),
    from: LocalDate.schema,
    file: z.strictObject({ name: z.string().max(200), content: z.base64().max(4 * Math.ceil(UPLOAD_LIMITS.maxFileBytes / 3)) }),
  }).transform(({ file, ...metadata }) => ({ ...metadata, file: { name: file.name, bytes: Buffer.from(file.content, 'base64') } })),
  operation: intakeProviderInvoice,
});
