/**
 * The personal data the `assessments` area holds, as Processing Registry declarations. Read by the
 * composition root.
 *
 * - `assessments.results`: Applications with the Acceptance of the notice, results (scores and an
 *   external result's summary and report, Data Class `performance`), Result Shares with their views
 *   and reflections. Basis: consent; withdrawing deletes (`deleteMyResult`). Kept until the Person
 *   deletes it, and disposed 90 days after the relationship ends. The export returns all of it; the
 *   erase handler deletes all of it.
 * - `assessments.professionals`: a professional's council registration and the Feedback Sessions
 *   they recorded (when and how, never what was said). Basis: legitimate interest; kept while active
 *   plus five years.
 * - `assessments.catalogue_history`: who saved each instrument version, recorded each review and
 *   classification and offered each campaign (the Host User id, `directory`), kept with the
 *   catalogue. No Person is the subject, so there is no export or erase handler.
 */
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../../kernel/http';
import { eraseResults, exportProfessional, exportResults } from './records';
import {
  assessmentsCampaign, assessmentsClassification, assessmentsFeedbackSession, assessmentsInstrumentVersion, assessmentsProfessional, assessmentsReflection,
  assessmentsResult, assessmentsTranslationReview,
} from './schema';

export const privacy = [
  {
    activity: 'assessments.results',
    purposeKey: 'huvela.assessments.privacy.results',
    dataClasses: ['performance', 'directory'],
    tables: [assessmentsResult, assessmentsReflection],
    legalBasis: 'consent',
    retention: 'assessments.results',
    export: exportResults,
    erase: eraseResults,
  },
  {
    activity: 'assessments.professionals',
    purposeKey: 'huvela.assessments.privacy.professionals',
    dataClasses: ['directory'],
    tables: [assessmentsProfessional, assessmentsFeedbackSession],
    legalBasis: 'legitimate_interest',
    retention: 'assessments.professional_registration',
    export: exportProfessional,
  },
  {
    activity: 'assessments.catalogue_history',
    purposeKey: 'huvela.assessments.privacy.catalogue_history',
    dataClasses: ['directory'],
    tables: [assessmentsInstrumentVersion, assessmentsTranslationReview, assessmentsClassification, assessmentsCampaign],
    legalBasis: 'legitimate_interest',
    retention: 'assessments.catalogue_history',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
