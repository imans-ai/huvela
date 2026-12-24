/**
 * Processing Registry declarations of operation group `results` of the `climate` area.
 *
 * - `climate.results_sharing`: who advanced a Round's results to each sharing stage (the Host User
 *   id), kept with the Release. The Release and its Drop Signals name nobody: they carry no person
 *   key, count only what the Release published, and have no export or erase handler per person.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { climateResultStage } from './schema';

export const privacy = [
  {
    activity: 'climate.results_sharing',
    purposeKey: 'huvela.climate.privacy.results_sharing',
    dataClasses: ['directory'],
    tables: [climateResultStage],
    legalBasis: 'legitimate_interest',
    retention: 'climate.survey_design',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
