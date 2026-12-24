import { z } from 'zod';
import { saveJourneySeries } from '../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.climate.manage',
  input: z.object({ surveyId: Id.schema, triggerKey: z.string(), seriesId: Id.schema.optional() }),
  operation: saveJourneySeries,
});
