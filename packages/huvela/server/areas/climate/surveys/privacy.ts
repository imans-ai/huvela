/**
 * Processing Registry declarations of operation group `surveys` of the `climate` area. Spread into
 * the area's `privacy.ts`.
 *
 * - `climate.survey_design`: who saved each Survey, revision and Question Bank item (the Host User
 *   id, `directory`), kept with the design. No Person is the subject, so there is no export or
 *   erase handler; the answers are the questionnaire kernel's, under its own declaration.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { climateBankItem, climateSurvey, climateSurveyRevision } from './schema';

export const privacy = [
  {
    activity: 'climate.survey_design',
    purposeKey: 'huvela.climate.privacy.survey_design',
    dataClasses: ['directory'],
    tables: [climateBankItem, climateSurvey, climateSurveyRevision],
    legalBasis: 'legitimate_interest',
    retention: 'climate.survey_design',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
