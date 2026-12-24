import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { goalsLink } from './schema';

export const privacy = [{
  activity: 'goals.alignment_authorship', purposeKey: 'huvela.goals_alignment.privacy', dataClasses: ['directory'],
  tables: [goalsLink], legalBasis: 'legitimate_interest', retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
