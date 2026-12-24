/**
 * Results (ADR 0009). The engine is the only way to read answers:
 *
 * - `aggregateCollection` serves the statistics of any collection, with small cells suppressed in
 *   anonymous and confidential ones. Those are released only once the collection is closed, so
 *   that comparing results before and after one more answer cannot isolate it.
 * - `collectionResponses` and `scoreResponse` give individual responses of identified collections
 *   only: each Respondent's effective revision per subject (`responseHistory`, in `revisions.ts`,
 *   gives every revision to the owning area), and only to a reader who holds the collection's Data
 *   Classes (`reading.ts`). Raw rows of an anonymous collection never leave the engine; individual
 *   results of a confidential collection wait for the release rules of the areas that need them.
 * - A response staff recorded on behalf of its Respondent (`submitOnBehalf`) says so in every
 *   read of it, with the means, the recorder and the note (`onBehalf`).
 * - `admissionStatus` says whether an admission was answered (participation is not secret), for
 *   modules that wait on it, such as Task evidence, and for the area of a rater group.
 * - A `survey` has none of these reads: its results are its one Release (`release.ts`), and nobody
 *   reads whether one person answered it (`notifyUnanswered` reminds without telling).
 */
import { and, asc, eq, inArray, ne, notExists, sql } from 'drizzle-orm';
import { HuvelaError } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { type About, aboutIs, aboutOf } from './about';
import { type AggregateResult, type AggregatedResponse, aggregateResponses } from './domain/aggregate';
import type { AnswerRow, AnswerValue, QuestionnaireDefinition } from './domain/definition';
import { type Score, type Scoring, score } from './domain/scoring';
import { findCollection, personOf } from './collections';
import { type AnswerReader, mayReadAnswers } from './reading';
import {
  type AdmissionState, type CollectionState, type GroupValues, type IdentityMode, type OnBehalfMeans, answer, collection, participation, questionnaireItem, response,
  responseReturn,
} from './schema';
import { loadVersion } from './versions';

export interface CollectionResults extends AggregateResult {
  readonly collectionId: Id;
  readonly identityMode: IdentityMode;
  readonly state: CollectionState;
  /** `null` in an identified collection, where nothing is suppressed. */
  readonly minGroupSize: number | null;
  /** How many were admitted and how many answered (who they are is participation, not results). */
  readonly participation: { readonly admitted: number; readonly answered: number };
}

/** How a response recorded by staff on behalf of its Respondent was received, and by whom. */
export interface RecordedOnBehalf {
  readonly means: OnBehalfMeans;
  /** The Host User (or machine principal) who recorded it. */
  readonly recordedBy: string;
  readonly note: string | null;
}

/** The on-behalf record of a stored response, or `null` when its Respondent sent it. */
export function onBehalfOf(row: { readonly onBehalfMeans: OnBehalfMeans | null; readonly onBehalfRecordedBy: string | null; readonly onBehalfNote: string | null }): RecordedOnBehalf | null {
  return row.onBehalfMeans !== null && row.onBehalfRecordedBy !== null
    ? { means: row.onBehalfMeans, recordedBy: row.onBehalfRecordedBy, note: row.onBehalfNote }
    : null;
}

/** One response of an identified collection: its Respondent's effective revision. */
export interface IdentifiedResponse {
  readonly id: Id;
  readonly respondentPersonId: Id;
  /** What the response is about, when its admission named a subject. */
  readonly about: About | null;
  /** 1, or more when earlier revisions were returned (`responseHistory` lists them). */
  readonly revision: number;
  /** Set when staff recorded it on the Respondent's behalf (`submitOnBehalf`). */
  readonly onBehalf: RecordedOnBehalf | null;
  readonly answers: Readonly<Record<string, AnswerValue>>;
}

export interface AdmissionStatus {
  readonly id: Id;
  readonly collectionId: Id;
  readonly personId: Id;
  readonly about: About | null;
  readonly state: AdmissionState;
  readonly collectionState: CollectionState;
}

interface StoredResponse {
  readonly id: Id;
  readonly respondentPersonId: Id | null;
  readonly about: About | null;
  readonly revision: number;
  readonly onBehalf: RecordedOnBehalf | null;
  readonly group: GroupValues;
  readonly answers: AnswerRow[];
}

/**
 * The responses of a collection with their answer rows: the effective revisions (no return row)
 * unless `allRevisions`; about one subject (`null`: about none) when `about` is given. Response
 * ids stay inside this module.
 */
export async function storedResponses(ctx: OperationContext, collectionId: Id, only: {
  respondents?: readonly Id[];
  responseId?: Id;
  allRevisions?: boolean;
  about?: About | null;
} = {}): Promise<StoredResponse[]> {
  const filters = [eq(response.organizationId, ctx.organization.id), eq(response.collectionId, collectionId)];
  if (only.respondents) {
    if (only.respondents.length === 0) return [];
    filters.push(inArray(response.respondentPersonId, [...only.respondents]));
  }
  if (only.responseId) filters.push(eq(response.id, only.responseId));
  if (only.about !== undefined) filters.push(aboutIs({ kind: response.aboutKind, id: response.aboutId }, only.about));
  if (!only.allRevisions && !only.responseId) {
    filters.push(notExists(ctx.tx.select({ id: responseReturn.id }).from(responseReturn)
      .where(and(eq(responseReturn.organizationId, response.organizationId), eq(responseReturn.responseId, response.id)))));
  }
  const heads = await ctx.tx.select({
    id: response.id,
    respondentPersonId: response.respondentPersonId,
    aboutKind: response.aboutKind,
    aboutId: response.aboutId,
    revision: response.revision,
    group: response.groupValues,
    onBehalfMeans: response.onBehalfMeans,
    onBehalfRecordedBy: response.onBehalfRecordedBy,
    onBehalfNote: response.onBehalfNote,
  })
    .from(response)
    .where(and(...filters))
    .orderBy(asc(response.id), asc(response.revision));
  if (heads.length === 0) return [];
  const rows = await ctx.tx.select({
    responseId: answer.responseId,
    item: questionnaireItem.key,
    number: answer.numberValue,
    option: answer.optionKey,
    text: answer.textValue,
  }).from(answer)
    .innerJoin(questionnaireItem, and(eq(questionnaireItem.organizationId, answer.organizationId), eq(questionnaireItem.id, answer.itemId)))
    .innerJoin(response, and(eq(response.organizationId, answer.organizationId), eq(response.id, answer.responseId)))
    .where(and(...filters))
    .orderBy(asc(questionnaireItem.position), asc(answer.optionKey));
  const byResponse = new Map(heads.map(({ aboutKind, aboutId, onBehalfMeans, onBehalfRecordedBy, onBehalfNote, ...head }) => [head.id, {
    ...head,
    about: aboutOf({ aboutKind, aboutId }),
    onBehalf: onBehalfOf({ onBehalfMeans, onBehalfRecordedBy, onBehalfNote }),
    answers: [] as AnswerRow[],
  }]));
  for (const { responseId, ...row } of rows) byResponse.get(responseId)?.answers.push(row);
  return [...byResponse.values()];
}

/** A stored response's answers in the shape the Respondent sent them. */
export function answersOf(definition: QuestionnaireDefinition, rows: readonly AnswerRow[]): Record<string, AnswerValue> {
  const answers: Record<string, AnswerValue> = {};
  for (const item of definition.items) {
    const mine = rows.filter(row => row.item === item.id);
    if (mine.length === 0) continue;
    if (item.type === 'multi_choice') answers[item.id] = mine.map(row => row.option!);
    // A number is stored as exact decimal text; it is sent and read back as a JSON number.
    else if (item.type === 'number') answers[item.id] = Number(mine[0]!.text);
    else answers[item.id] = mine[0]!.number ?? mine[0]!.option ?? mine[0]!.text;
  }
  return answers;
}

export function noIndividualResults(identityMode: IdentityMode): HuvelaError {
  return new HuvelaError('no_access', {
    i18nKey: 'huvela.questionnaire.errors.no_individual_results',
    params: { identityMode },
    message: `Individual responses of a ${identityMode} collection are not available`,
  });
}

/**
 * The statistics of a collection: the filtered total and one cell per combination of the
 * `groupBy` dimensions, small cells suppressed (anonymous and confidential), free text only for
 * the whole collection. Anonymous and confidential results wait until the collection is closed.
 */
export const aggregateCollection = defineQuery('questionnaire.aggregate', async (ctx, input: {
  collectionId: Id;
  groupBy?: readonly string[];
  filters?: GroupValues;
}): Promise<CollectionResults> => {
  const target = await findCollection(ctx, input.collectionId);
  if (target.protocol === 'survey') throw surveyRefusal('survey_release_only', 'A survey\'s results are its one Release (readRelease)');
  const identified = target.identityMode === 'identified';
  if (!identified && target.state === 'open') {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.results_after_close',
      message: 'Results of an anonymous or confidential collection are released when it closes',
    });
  }
  const version = await loadVersion(ctx, target.versionId);
  const responses: AggregatedResponse[] = (await storedResponses(ctx, target.id)).map(({ group, answers }) => ({ group, answers }));
  const minGroupSize = identified ? null : target.minGroupSize;
  const result = aggregateResponses(version.definition, responses, {
    dimensions: target.dimensions,
    groupBy: input.groupBy ?? [],
    filters: input.filters ?? {},
    minGroupSize,
  });
  const counts = await ctx.tx.select({ state: participation.state, count: sql<number>`count(*)::int` })
    .from(participation)
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.collectionId, target.id), ne(participation.state, 'withdrawn')))
    .groupBy(participation.state);
  const answered = counts.find(row => row.state === 'answered')?.count ?? 0;
  return {
    collectionId: target.id,
    identityMode: target.identityMode,
    state: target.state,
    minGroupSize,
    participation: { admitted: counts.reduce((sum, row) => sum + row.count, 0), answered },
    ...result,
  };
});

/**
 * The responses of an identified collection, optionally of some Respondents only, or only about
 * one subject (`about: null`: only those about none). `reader` names the Host Permission the area
 * reads under and whom the answers are about; a reader no rule covers for the collection's Data
 * Classes gets none.
 */
export const collectionResponses = defineQuery('questionnaire.responses', async (ctx, input: {
  collectionId: Id;
  respondentPersonIds?: readonly Id[];
  about?: About | null;
  reader: AnswerReader;
}): Promise<IdentifiedResponse[]> => {
  const target = await findCollection(ctx, input.collectionId);
  if (target.identityMode !== 'identified') throw noIndividualResults(target.identityMode);
  if (!await mayReadAnswers(ctx, target, input.reader)) return [];
  const version = await loadVersion(ctx, target.versionId);
  const only = { respondents: input.respondentPersonIds, ...(input.about !== undefined ? { about: input.about } : {}) };
  return (await storedResponses(ctx, target.id, only)).map(stored => ({
    id: stored.id,
    respondentPersonId: stored.respondentPersonId!,
    about: stored.about,
    revision: stored.revision,
    onBehalf: stored.onBehalf,
    answers: answersOf(version.definition, stored.answers),
  }));
});

/** Used only by the owner’s audited data-subject export, after it resolves the subject's records.
 * No drafts, unidentified responses, on-behalf notes or staff recording identifiers are returned.
 */
export async function recruitmentAnswersForExport(ctx: OperationContext, input: { collectionId: Id; about: About; respondentPersonIds: readonly Id[] }) {
  if (!ctx.can('huvela.privacy.manage')) return new Map<Id, Readonly<Record<string, AnswerValue>>>();
  const target = await findCollection(ctx, input.collectionId);
  if (target.identityMode !== 'identified' || target.answerClass !== 'recruitment' || target.participationClass !== 'recruitment') return new Map<Id, Readonly<Record<string, AnswerValue>>>();
  const version = await loadVersion(ctx, target.versionId);
  const rows = await storedResponses(ctx, target.id, { about: input.about, respondents: input.respondentPersonIds });
  return new Map(rows.map(row => [row.respondentPersonId!, answersOf(version.definition, row.answers)] as const));
}

/**
 * The score of one response of an identified collection, by the area's own scoring, for a reader
 * who holds the collection's Data Classes (`not_found` for anyone else).
 */
export const scoreResponse = defineQuery('questionnaire.score', async (ctx, input: { responseId: Id; scoring: Scoring; reader: AnswerReader }): Promise<Score> => {
  const [head] = await ctx.tx.select({ collectionId: response.collectionId, identityMode: response.identityMode, versionId: response.versionId })
    .from(response)
    .where(and(eq(response.organizationId, ctx.organization.id), eq(response.id, input.responseId)));
  const missing = () => new HuvelaError('not_found', { params: { subject: 'questionnaire_response' } });
  if (!head) throw missing();
  if (head.identityMode !== 'identified') throw noIndividualResults(head.identityMode);
  if (!await mayReadAnswers(ctx, await findCollection(ctx, head.collectionId), input.reader)) throw missing();
  const version = await loadVersion(ctx, head.versionId);
  const [stored] = await storedResponses(ctx, head.collectionId, { responseId: input.responseId });
  return score(version.definition, stored!.answers, input.scoring);
});

/**
 * Whether an admission was answered, and whether its collection is still open. Refused for a
 * survey.
 */
export const admissionStatus = defineQuery('questionnaire.admissionStatus', async (ctx, input: { admissionId: Id }): Promise<AdmissionStatus> => {
  const [row] = await ctx.tx.select({
    id: participation.id,
    collectionId: participation.collectionId,
    personId: participation.personId,
    aboutKind: participation.aboutKind,
    aboutId: participation.aboutId,
    state: participation.state,
    collectionState: collection.state,
    protocol: collection.protocol,
  }).from(participation)
    .innerJoin(collection, and(eq(collection.organizationId, participation.organizationId), eq(collection.id, participation.collectionId)))
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.id, input.admissionId)));
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_admission' } });
  if (row.protocol === 'survey') throw surveyRefusal('admission_status_survey', 'Whether one person answered a survey is not read; reminders go through notifyUnanswered');
  return {
    id: row.id,
    collectionId: row.collectionId,
    personId: personOf(row),
    about: aboutOf(row),
    state: row.state,
    collectionState: row.collectionState,
  };
});

function surveyRefusal(rule: string, message: string): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: `huvela.questionnaire.errors.${rule}`, message });
}
