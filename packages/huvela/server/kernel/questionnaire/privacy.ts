/**
 * The personal data the questionnaire engine holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * - **Participation**: who was admitted to which collection and whether they answered. Exported
 *   per Person.
 * - **Identified and confidential responses**: the answers of a known Respondent. Exported per
 *   Person. What the answers mean, and how long the consuming area must keep them, belong to that
 *   area; the engine erases nothing on its own, except what the area discards (`discardResponse`,
 *   consent withdrawn) and drafts left idle for 30 days. Every revision is exported; the reason a
 *   response was returned and an unsent draft belong to the same activity, and so do the means,
 *   recorder and note of an answer staff recorded on the Respondent's behalf.
 * - **Anonymous responses**: stored with no link to the Respondent (ADR 0009), so they cannot be
 *   found, exported or erased per person; that a person answered is recorded separately, as
 *   participation. The privacy notice of an anonymous collection must say so; the purpose copy of
 *   this declaration says it in the processing record. A survey's answers wait in its sealed buffer
 *   until close, which deletes them; its kept comments are written with no key to anything. Neither
 *   can be found per person.
 *
 * Classes: each collection declares the Data Class of its answers and of its participation when an
 * area opens it, so these activities hold any class; an export names each row's class.
 *
 * The codes of legal basis and retention are resolved by the privacy kernel and the Country Pack.
 */
import { and, asc, eq } from 'drizzle-orm';
import { DATA_CLASSES, type ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import {
  answer, collection, participation, questionnaire, questionnaireBuffer, questionnaireItem, questionnaireText, questionnaireVersion, response, responseDraft,
  responseReturn,
} from './schema';

async function participationOf(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    admittedAt: participation.createdAt,
    questionnaire: questionnaire.key,
    identityMode: collection.identityMode,
    dataClass: collection.participationClass,
    aboutKind: participation.aboutKind,
    aboutId: participation.aboutId,
    state: participation.state,
  }).from(participation)
    .innerJoin(collection, and(eq(collection.organizationId, participation.organizationId), eq(collection.id, participation.collectionId)))
    .innerJoin(questionnaireVersion, and(eq(questionnaireVersion.organizationId, collection.organizationId), eq(questionnaireVersion.id, collection.versionId)))
    .innerJoin(questionnaire, and(eq(questionnaire.organizationId, questionnaireVersion.organizationId), eq(questionnaire.id, questionnaireVersion.questionnaireId)))
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.personId, personId)))
    .orderBy(asc(participation.createdAt));
}

async function identifiedAnswersOf(ctx: OperationContext, personId: Id) {
  return ctx.tx.select({
    submittedAt: response.createdAt,
    questionnaire: questionnaire.key,
    dataClass: collection.answerClass,
    aboutKind: response.aboutKind,
    aboutId: response.aboutId,
    revision: response.revision,
    onBehalfMeans: response.onBehalfMeans,
    onBehalfRecordedBy: response.onBehalfRecordedBy,
    onBehalfNote: response.onBehalfNote,
    item: questionnaireItem.key,
    number: answer.numberValue,
    option: answer.optionKey,
    text: answer.textValue,
  }).from(response)
    .innerJoin(collection, and(eq(collection.organizationId, response.organizationId), eq(collection.id, response.collectionId)))
    .innerJoin(answer, and(eq(answer.organizationId, response.organizationId), eq(answer.responseId, response.id)))
    .innerJoin(questionnaireItem, and(eq(questionnaireItem.organizationId, answer.organizationId), eq(questionnaireItem.id, answer.itemId)))
    .innerJoin(questionnaireVersion, and(eq(questionnaireVersion.organizationId, response.organizationId), eq(questionnaireVersion.id, response.versionId)))
    .innerJoin(questionnaire, and(eq(questionnaire.organizationId, questionnaireVersion.organizationId), eq(questionnaire.id, questionnaireVersion.questionnaireId)))
    .where(and(eq(response.organizationId, ctx.organization.id), eq(response.respondentPersonId, personId)))
    .orderBy(asc(response.createdAt), asc(response.revision), asc(questionnaireItem.position));
}

export const privacy = [
  {
    activity: 'questionnaire.participation',
    purposeKey: 'huvela.questionnaire.privacy.participation',
    dataClasses: DATA_CLASSES,
    tables: [participation],
    legalBasis: 'legitimate_interest',
    retention: 'questionnaire.participation',
    export: participationOf,
  },
  {
    activity: 'questionnaire.identified_responses',
    purposeKey: 'huvela.questionnaire.privacy.identified_responses',
    dataClasses: DATA_CLASSES,
    tables: [response, answer, responseReturn, responseDraft],
    legalBasis: 'legitimate_interest',
    retention: 'questionnaire.identified_responses',
    export: identifiedAnswersOf,
  },
  {
    // No export and no erase handler: an anonymous answer cannot be found per person.
    activity: 'questionnaire.anonymous_responses',
    purposeKey: 'huvela.questionnaire.privacy.anonymous_responses',
    dataClasses: DATA_CLASSES,
    tables: [response, answer, questionnaireBuffer, questionnaireText],
    legalBasis: 'legitimate_interest',
    retention: 'questionnaire.anonymous_responses',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
