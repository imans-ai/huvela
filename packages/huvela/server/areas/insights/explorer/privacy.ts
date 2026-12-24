/**
 * Processing Registry declarations of operation group `explorer` of the `insights` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { insightsPinboard, insightsPinboardItem, insightsView, insightsViewShare } from './schema';

export const privacy = [{
  activity: 'insights.saved_views', purposeKey: 'huvela.insights.explorer.privacy', dataClasses: ['directory'],
  tables: [insightsView, insightsViewShare, insightsPinboard, insightsPinboardItem], legalBasis: 'contract', retention: 'insights.saved_views',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
