/**
 * The personal data the `competencies` area holds, as Processing Registry declarations. Read by the
 * composition root.
 *
 * - `competencies.assessments`: the assessed levels of an Employment Relationship (Data Class
 *   `performance`, relationship-level), recorded from released review results. Default basis:
 *   legitimate interest; kept with the personnel record of the relationship (the labour-records rule
 *   of the Country Pack). Consent is never the basis. The export returns every row, superseded and
 *   withdrawn ones included; the erase handler deletes the rows of the Legal Entity disposed of.
 * - `competencies.library_history`: who published each version of the library, scale and profile
 *   (the Host User id, `directory`), kept with the rows for the history of the library. No Person is
 *   named, so there is no export or erase handler.
 */
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../../kernel/http';
import { eraseAssessments, exportAssessments } from './assessments';
import { privacy as observations } from './observations/privacy';
import { competenciesAssessment, competenciesCompetencyVersion, competenciesProfileVersion, competenciesScaleVersion } from './schema';

export const privacy = [
  {
    activity: 'competencies.assessments',
    purposeKey: 'huvela.competencies.privacy.assessments',
    dataClasses: ['performance', 'directory'],
    tables: [competenciesAssessment],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportAssessments,
    erase: eraseAssessments,
  },
  {
    activity: 'competencies.library_history',
    purposeKey: 'huvela.competencies.privacy.library_history',
    dataClasses: ['directory'],
    tables: [competenciesCompetencyVersion, competenciesScaleVersion, competenciesProfileVersion],
    legalBasis: 'legitimate_interest',
    retention: 'competencies.library_history',
  },
  ...observations,
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
