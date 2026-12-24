import { catalogKindDetail } from '../../kernel/catalog';
import { defineQuery } from '../../kernel/http';
import { denied } from './access';
import { readiness, readinessCodes } from './catalogs';

export const reviewPeriods = { plan: 12, nomination: 12, exitRisk: 6 } as const;

export const successionSettings = defineQuery('succession.settings', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can('huvela.succession.configure')) throw denied();
  const catalog = await catalogKindDetail(ctx, { kind: readiness.key });
  const rank = (code: string) => readinessCodes.includes(code) ? readinessCodes.indexOf(code) : readinessCodes.length;
  return { readiness: { ...catalog, items: [...catalog.items].sort((a, b) => rank(a.code) - rank(b.code) || a.code.localeCompare(b.code)) }, reviewPeriods };
});
