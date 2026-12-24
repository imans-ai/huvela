/**
 * Processing Registry declarations of operation group `alerts` of the `insights` area. Spread into
 * the area's `privacy.ts`.
 */
import { insightsAlertFiring } from './schema';

export const privacy = [{
  activity: 'insights.alert_firings', purposeKey: 'huvela.insights.alerts.privacy', dataClasses: ['directory'],
  tables: [insightsAlertFiring], legalBasis: 'contract', retention: 'analytics.results',
}] as const;
