import { catalogItems, defineCatalogKind } from '../../../kernel/catalog';
import { defineQuery } from '../../../kernel/http';

export const causeFactor = defineCatalogKind({ key: 'safety.cause_factor', labelKey: 'huvela.safetyOccurrences.factor' });
export const causeFactorOptions = defineQuery('safety.causeFactorOptions', (ctx, _input: Record<string, never>) => catalogItems(ctx, { kind: causeFactor.key }));
