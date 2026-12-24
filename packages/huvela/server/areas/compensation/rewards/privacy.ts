/**
 * Processing Registry declarations of operation group `rewards` of the `compensation` area. Spread
 * into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { benefitElection, lifeEvent, rewardStatement } from './schema';

export const privacy = [{
  activity: 'compensation.total_reward',
  purposeKey: 'huvela.compensation.rewards.privacy',
  dataClasses: ['compensation'],
  tables: [rewardStatement],
  legalBasis: 'contract',
  retention: 'labour.records',
}, {
  activity: 'compensation.benefit_choice', purposeKey: 'huvela.compensation.rewards.choices', dataClasses: ['compensation'],
  tables: [benefitElection], legalBasis: 'contract', retention: 'labour.records',
}, {
  activity: 'compensation.benefit_life_event', purposeKey: 'huvela.compensation.rewards.life_events', dataClasses: ['personal_identity'],
  tables: [lifeEvent], legalBasis: 'contract', retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
