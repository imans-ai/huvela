/**
 * The subject kinds of the questionnaire engine, registered from its composition file. An answer
 * to an anonymous collection never becomes a subject: its audit event is about the admission.
 */
import { defineSubjectKind, subjectKinds } from '../ids';

export const versionKind = defineSubjectKind('questionnaire_version');
export const collectionKind = defineSubjectKind('questionnaire_collection');
export const admissionKind = defineSubjectKind('questionnaire_admission');
export const responseKind = defineSubjectKind('questionnaire_response');
/** One dated Organization minimum of an anonymous family. */
export const minimumKind = defineSubjectKind('questionnaire_minimum');

export function registerQuestionnaireKinds(): void {
  for (const kind of [versionKind, collectionKind, admissionKind, responseKind, minimumKind]) subjectKinds.register(kind, 'questionnaire');
}
