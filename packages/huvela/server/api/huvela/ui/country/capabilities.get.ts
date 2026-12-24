import { z } from 'zod';
import { countryCapabilities } from '../../../../kernel/country';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';

/**
 * GET /api/huvela/ui/country/capabilities?country=BR — the capability of every port for one country,
 * for the banners and the "records only" notice any screen may show.
 */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({ country: z.string(), on: LocalDate.schema.optional() }),
  operation: countryCapabilities,
});
