import { z } from 'zod';
import { journeyReleaseLinks } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.climate.view',
  input: z.object({}),
  operation: journeyReleaseLinks,
});
