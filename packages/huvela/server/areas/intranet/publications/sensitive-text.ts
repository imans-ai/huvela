import { portFor } from '../../../kernel/country';
import { defineQuery } from '../../../kernel/http';
import { listLegalEntities } from '../../../kernel/structure';
import { conductPort } from '../announcements/ports';
import { noPermission } from './errors';
import { INTRANET_VIEW, intranetToday } from './kinds';

/** Send advisory terms, never the author's draft. Matching stays in the editor. */
export const sensitiveTextTerms = defineQuery('intranet.sensitiveTextTerms', async (ctx, _input: Record<string, never>): Promise<{ terms: readonly string[] }> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  const entities = await listLegalEntities(ctx, {});
  const countries = new Set(['ZZ', ...entities.map(entity => entity.country)]);
  const on = intranetToday(ctx);
  const terms = [...countries].flatMap(country => portFor({ country }, conductPort, on).policy(on).sensitiveTextTerms ?? []);
  return { terms: [...new Set(terms)] };
});
