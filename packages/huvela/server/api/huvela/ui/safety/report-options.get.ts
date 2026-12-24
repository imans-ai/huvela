import { z } from 'zod';
import { ethicsAddress } from '../../../../areas/safety';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { listEstablishments } from '../../../../kernel/structure';

const reportOptions = defineQuery('safety.reportOptions', async (ctx, _input: Record<string, never>) => {
  const establishments = await listEstablishments(ctx, {});
  return Promise.all(establishments.map(async ({ id, attributes, legalEntityName }) => ({ id, name: attributes?.name ?? legalEntityName, ...(await ethicsAddress(ctx, { establishmentId: id })) })));
});

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({}), operation: reportOptions });
