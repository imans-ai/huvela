/**
 * Operation group `figures` of the `insights` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/insights/index.ts`), which lists one line
 * per group.
 */
import { officialFigures } from '../../../kernel/analytics';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { LocalDate } from '../../../kernel/time';

export const figures = defineQuery('insights.figures', (ctx, input: { date?: LocalDate }) => {
  if (!ctx.can('huvela.insights.view')) throw new HuvelaError('no_permission');
  return officialFigures(ctx, input);
});
