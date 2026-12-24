/**
 * Operation group `insights` of the `recruiting` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/recruiting/index.ts`), which lists one line
 * per group.
 */
export { diversityFunnel, openingFunnel, reasonsReport, recruitingInsights, requisitionAgeing, sourceReport, timeToFill, workload } from './reports';
export { recruitingFacts } from './facts';
export { workforceSlotFacts } from './workforce';
export { RECRUITING_INSIGHTS } from './reports';
export { RECRUITING_ANALYTICS_REPORTS, recruitingAnalytics } from './analytics';
