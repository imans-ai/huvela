/**
 * Processing Registry declarations of operation group `observations` of the `competencies` area.
 * Spread into the area's `privacy.ts`.
 *
 * - `competencies.observations`: Competency Observations (Data Class `development`, Person-level)
 *   and the Reference Person labels a person publishes (`directory`). Default basis: legitimate
 *   interest; kept until two years after the end of the Person's last relationship (a default the
 *   Organization may extend, flagged for validation). The export returns every Observation and
 *   label; the erase handler deletes them once the Person has no relationship in force.
 *
 * Direct assessments are rows of `competencies_assessment` and follow `competencies.assessments`
 * (the area's declaration), like every assessed level. The tag mappings name no Person.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { eraseObservations, exportObservations } from './observations';
import { competenciesObservation, competenciesReferencePerson } from './schema';

export const privacy = [
  {
    activity: 'competencies.observations',
    purposeKey: 'huvela.competencies.privacy.observations',
    dataClasses: ['development', 'directory'],
    tables: [competenciesObservation, competenciesReferencePerson],
    legalBasis: 'legitimate_interest',
    retention: 'competencies.observations',
    export: exportObservations,
    erase: eraseObservations,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
