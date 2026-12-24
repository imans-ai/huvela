import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { goalsIndicator, goalsIndicatorMaintainer, goalsIndicatorReading } from './schema';

export const privacy = [{
  activity: 'goals.indicator_authorship', purposeKey: 'huvela.goals_indicators.privacy', dataClasses: ['directory'],
  tables: [goalsIndicator, goalsIndicatorMaintainer, goalsIndicatorReading], legalBasis: 'legitimate_interest', retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
