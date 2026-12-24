/**
 * Processing Registry declarations of operation group `plans` of the `insights` area. Spread into
 * the area's `privacy.ts`.
 */
import { insightsPlanFinding, insightsPlanReview } from './schema';

export const privacy = [{
  activity: 'insights.plan_findings', purposeKey: 'huvela.insights.plans.privacy', dataClasses: ['employment'],
  tables: [insightsPlanFinding, insightsPlanReview], legalBasis: 'legitimate_interest', retention: 'insights.plan_findings',
}] as const;
