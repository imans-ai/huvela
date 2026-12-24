/**
 * Server entry point of the `questionnaire` kernel module: one engine for anything that asks
 * questions and stores answers (ADR 0009). Areas own the meaning; the
 * engine owns versions, identity modes and aggregates, so that a promise of anonymity is kept by
 * how answers are stored and by the only interface that returns results.
 *
 * The module's only public surface (ADR 0010). Areas call it under their own Permissions:
 *
 * ```ts
 * const { versionId } = await publishQuestionnaire(ctx, { definition });          // from code
 * const raters = await openCollection(ctx, { versionId, identityMode: 'anonymous', protocol: 'rater_group', dataClass: 'performance', dimensions: ['relation'] });
 * await admitRespondent(ctx, { collectionId: raters.id, respondent: { personId, userId }, group: { relation: 'peer' } });
 * // the Respondent answers on their For me page (`submitAnswers`)
 * await closeCollection(ctx, { collectionId: raters.id });
 * const results = await raterGroupResults(ctx, { collectionId: raters.id, relations: ['peer', 'report', 'other'] });
 *
 * // identified collections: the Respondent saves and resumes a draft; the owning area
 * // returns a response for a new revision, discards one when consent is withdrawn, or withdraws
 * // an unanswered admission
 * await saveDraftAnswers(ctx, { admissionId, answers: { workload: 4 }, expectedVersion: 0 });
 * await returnResponse(ctx, { responseId, reason: 'Please add an example' });
 * const revisions = await responseHistory(ctx, { collectionId, personId });
 * await discardResponse(ctx, { collectionId, personId, reason: 'Consent withdrawn' });
 * await withdrawAdmission(ctx, { admissionId, reason: 'Left the review' });
 *
 * // about subjects and the Collection's class: one interviewer scores two candidates in
 * // one Collection; a reader gets the answers only when one rule gives them its class
 * const kit = await openCollection(ctx, { versionId, identityMode: 'identified', dataClass: 'recruitment' });
 * await admitRespondent(ctx, { collectionId: kit.id, respondent, about: { kind: evaluationKind, id: firstEvaluationId } });
 * await admitRespondent(ctx, { collectionId: kit.id, respondent, about: { kind: evaluationKind, id: secondEvaluationId } });
 * const scorecards = await collectionResponses(ctx, {
 *   collectionId: kit.id,
 *   about: { kind: evaluationKind, id: firstEvaluationId },
 *   reader: { capability: 'huvela.recruiting.view', subject: { personId: candidatePersonId } },
 * });
 *
 * // answers on behalf: the opening area names the Permission its staff record under; a
 * // scorecard taken on paper for an interviewer with no Host User is shown as such in every read
 * const panel = await openCollection(ctx, { versionId, identityMode: 'identified', dataClass: 'recruitment', onBehalfCapability: 'huvela.recruiting.manage' });
 * await submitOnBehalf(ctx, { admissionId, answers: { communication: 3 }, means: 'paper', note: 'Scanned scorecard' });
 *
 * // item types and options: dates, exact numbers, yes/no, a Document or a Person, display-only
 * // headings, a one-level condition, "not applicable" on a scale or eNPS, and a comment required at
 * // or below a scale point
 * await publishQuestionnaire(ctx, { definition: { key: 'services.leave_request', title, items: [
 *   { id: 'about', type: 'heading', text },
 *   { id: 'first_day', type: 'date', text },
 *   { id: 'has_cover', type: 'yes_no', text },
 *   { id: 'cover', type: 'person', text, showIf: { item: 'has_cover', anyOf: ['yes'] } },
 *   { id: 'support', type: 'scale', text, scale: { min: 1, max: 5 }, allowNotApplicable: true, commentAtOrBelow: { point: 2, item: 'why' } },
 *   { id: 'why', type: 'text', text, required: false },
 * ] } });
 * const candidates = await admissionPeople(ctx, { admissionId, item: 'cover', text: 'ana' }); // the Respondent's picker
 *
 * // protocols: an anonymous collection is a survey, read only as one Release computed at
 * // close from a sealed buffer through `disclosure`, or a rater group, read pooled after close
 * const survey = await openCollection(ctx, {
 *   versionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment',
 *   dimensions: ['unit_top', { code: 'reporting_group', nestedIn: 'unit_top', minimum: 7 }],
 *   release: { views: [{ key: 'by_unit', groupBy: ['unit_top'] }], bands: { workload: { 1: 'unfavourable', 2: 'unfavourable', 3: 'neutral', 4: 'favourable', 5: 'favourable' } }, expectedGroups },
 * });
 * await notifyUnanswered(ctx, { collectionId: survey.id, notification: { type: reminderType } }); // { reminded: 12 }
 * await closeCollection(ctx, { collectionId: survey.id });
 * const byUnit = await readRelease(ctx, { collectionId: survey.id, view: 'by_unit' });
 * const comments = await reviewableTexts(ctx, { collectionId: survey.id, item: 'comment' });
 * await setOrganizationMinimum(ctx, { family: 'survey', minGroupSize: 7, reason: 'Works council agreement' });
 *
 * // rater group results: after close, the one cut the fixed rule selects (each Relation at
 * // or above the minimum, else the pool, else nothing) with exact sums and counts per item, and the
 * // comments under random handles; the opening area redacts one comment by its handle
 * // { cut: 'pooled', groups: [{ relations: ['peer', 'report'], responses: 5, items: [{ item: 'teamwork', count: 5, sum: 19, … }] }], texts: [{ handle, item: 'comment', text }] }
 * await redactText(ctx, { collectionId: raters.id, handle: results.texts[0]!.handle, reason: 'Insulting wording' });
 * ```
 *
 * What it hides: the validated definition document and its item index; stable item and option
 * ids, hidden and never removed or retyped; a response pinning its version; one row per answer;
 * how an anonymous answer is stored (no Respondent, a random id, no submission time, participation
 * with no key to the response); the minimum group size (default 5, never below 3) and the
 * complementary suppression applied to every cell; free text kept out of breakdowns; drafts and
 * their disposal after 30 idle days; revisions, of which reads count only the effective one; an
 * admission found through the viewer's Host User or the Person linked to it; uniqueness per
 * collection, Respondent and About Subject (none in an anonymous collection); the class check and
 * Access Log of every read of individual answers; the classes of older collections
 * (`performance` answers, `employment` participation); the access check of an answer recorded on
 * behalf, under the collection's declared Permission and classes; how a date, an exact number, a
 * Document id, a Person id, yes/no and "not applicable" are stored; which items a condition hides
 * and that their answers are dropped; "not applicable" counted apart and left out of means and
 * scores; the check that a Person answer names a Person the people port knows; the family minimums
 * and their dated rows; the sealed buffer, the joint rule's table built from it, the digest, the
 * shuffled comments and the deletion of the buffer at close; the 24-month disposal of a survey
 * left open; the pooling rule of a rater group, its exact sums, its handles and the disposal of a
 * redacted comment.
 *
 * What it never offers: raw rows of an anonymous collection, a change of identity mode after the
 * first response, an attachment or Person item in an anonymous collection, conditions more than one
 * level deep, stored formulas, or anything about cycles, reviewers, eligibility or structure; for a
 * survey: response rows, an aggregate query, an admission's status, a condition, or a breakdown
 * its plan did not name.
 */
export { publishQuestionnaire } from './versions';
export type { PublishedVersion } from './versions';
export {
  DEFAULT_MIN_GROUP_SIZE, MIN_GROUP_SIZE_FLOOR, admitRespondent, changeIdentityMode, closeCollection, openCollection,
} from './collections';
export type { AdmissionView, CollectionView, Respondent } from './collections';
export { DEFAULT_FAMILY_MINIMUMS, organizationMinimum, setOrganizationMinimum } from './minimums';
export type { OrganizationMinimum } from './minimums';
export { SURVEY_MAX_OPEN_MONTHS, disposeSurveyTexts, readRelease, reviewableTexts, surveyMeetsMinimum, surveyTextsExpireAt } from './release';
export type { ReleaseView, ReviewableText } from './release';
export { notifyUnanswered, registerReminderSender } from './reminders';
export type { Reminder, ReminderDelivery, ReminderSender } from './reminders';
export { DEFAULT_COMMENT_MINIMUM, DEFAULT_DETAIL_MINIMUM, MAX_RELEASE_VIEWS, TOTAL_VIEW } from './domain/plan';
export type { DimensionInput, PlannedComposite, PlannedDimension, PlannedGroup, PlannedView, ReleasePlan, ReleasePlanInput } from './domain/plan';
export { EXACT_PARTICIPATION_FROM, RELEASE_ALGORITHM } from './domain/release';
export type { PublishedCount, ReleaseDocument, ReleasedCell, ReleasedItem, Share } from './domain/release';
export type { About } from './about';
export type { AnswerReader } from './reading';
export { admissionPeople, admissionToAnswer, myAdmissions, saveDraftAnswers, submitAnswers, submitOnBehalf } from './answering';
export type { AdmissionSummary, AdmissionToAnswer, PersonOption } from './answering';
export { DRAFT_IDLE_DAYS } from './drafts';
export type { DraftView } from './drafts';
export { discardResponse, responseHistory, returnResponse, withdrawAdmission } from './revisions';
export type { ResponseRevision } from './revisions';
export { admissionStatus, aggregateCollection, collectionResponses, recruitmentAnswersForExport, scoreResponse } from './results';
export { raterGroupResults, redactText } from './rater-groups';
export type { RaterGroupResults, RaterText, TextHandle } from './rater-groups';
export type { HiddenRaterItem, RaterCut, RaterGroup, RaterItem, ShownRaterItem } from './domain/rater-group';
export type { AdmissionStatus, CollectionResults, IdentifiedResponse, RecordedOnBehalf } from './results';
export { registerQuestionnaireKinds } from './kinds';
export { registerQuestionnaireWork } from './registration';
export { ADMISSION_STATES, COLLECTION_STATES, IDENTITY_MODES, MINIMUM_FAMILIES, ON_BEHALF_MEANS, PROTOCOLS } from './schema';
export type { AdmissionState, CollectionState, GroupValues, IdentityMode, MinimumFamily, OnBehalfMeans, Protocol } from './schema';
export { ITEM_TYPES, MAX_TEXT_LENGTH, NOT_APPLICABLE, YES_NO } from './domain/definition';
export type { AnswerValue, ItemType, LocalizedText, QuestionnaireDefinition, QuestionnaireItem } from './domain/definition';
export type { AggregateResult, CellResult, CountOf, ItemResult, TextResult } from './domain/aggregate';
export type { Score, ScoreMap, Scoring } from './domain/scoring';
