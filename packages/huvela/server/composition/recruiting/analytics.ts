import { RECRUITING_ANALYTICS_REPORTS, RECRUITING_INSIGHTS, recruitingAnalytics, recruitingFacts } from '../../areas/recruiting';
import { registerBoard, registerFactSource, registerReleasedCells } from '../../kernel/analytics';

const copy = 'huvela.recruiting.insights.analytics';

export function register(): void {
  for (const source of recruitingFacts) registerFactSource(source);
  for (const name of RECRUITING_ANALYTICS_REPORTS) {
    registerReleasedCells({
      code: `recruiting.${name}`, labelKey: `${copy}.${name}`, permission: RECRUITING_INSIGHTS,
      read: (ctx, input) => recruitingAnalytics(ctx, { name, ...input }),
    });
  }
  registerBoard({ code: 'recruiting.insights', labelKey: `${copy}.board`, audience: 'recruiting', permission: RECRUITING_INSIGHTS,
    tiles: RECRUITING_ANALYTICS_REPORTS.map(key => ({ key, released: `recruiting.${key}`, display: 'table', months: 12 })),
  });
}
