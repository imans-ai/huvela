import { z } from 'zod';
import { countryPacks } from '../../../../kernel/country';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';

/** GET /api/huvela/ui/country/packs — the Country packs page: packs, capability map, datasets. */
export default defineHuvelaRoute({
  permission: 'huvela.country.view',
  input: z.object({ on: LocalDate.schema.optional() }),
  operation: countryPacks,
});
