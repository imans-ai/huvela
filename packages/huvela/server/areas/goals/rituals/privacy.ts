/**
 * Processing Registry declarations of operation group `rituals` of the `goals` area. Spread into
 * the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { goalsComment, goalsInitiative, goalsRitual, goalsRitualAgendaEntry, goalsRitualDecision, goalsRitualParticipant } from './schema';

export const privacy = [{
  activity: 'goals.ritual_narrative', purposeKey: 'huvela.goals_rituals.privacy', dataClasses: ['directory', 'performance'],
  tables: [goalsRitual, goalsRitualParticipant, goalsRitualAgendaEntry, goalsRitualDecision, goalsComment, goalsInitiative],
  legalBasis: 'legitimate_interest', retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
