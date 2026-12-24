/**
 * Processing Registry declarations of operation group `deliveries` of the `insights` area. Spread
 * into the area's `privacy.ts`.
 */
import { insightsSchedule } from './schema';

export const privacy = [{
  activity: 'insights.schedules', purposeKey: 'huvela.insights.deliveries.privacy', dataClasses: ['directory'],
  tables: [insightsSchedule], legalBasis: 'contract', retention: 'insights.schedules',
}] as const;
