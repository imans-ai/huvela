/**
 * Answering (ADR 0009): what a Respondent sees of their admissions, and how their answers are
 * stored. Every operation here is about the viewer's own admissions; another person's admission
 * is "not found".
 *
 * How an answer to an anonymous collection is stored, and why:
 * - the response has no Respondent (the database checks it) and its id is random (UUID v4), so
 *   neither a column nor the order of ids leads back to a person;
 * - the response and its answers carry no submission time: their `created_at` is the day the
 *   collection opened, the same for every response, so they cannot be matched with the admission's
 *   audit event or with the order in which people answered;
 * - the admission records only that its Respondent answered, with no key to the response, and its
 *   group values are cleared, so it keeps no copy of what the response is grouped by;
 * - the audit event is about the admission ("this person answered"), never about the response,
 *   and the command returns nothing that names the response;
 * - nothing about the request (address, user agent) is stored anywhere.
 *
 * An admission is the viewer's when it names their Host User or the Person linked to it. In an
 * identified or confidential collection the viewer may save a draft (`saveDraftAnswers`) and, after
 * the owning area returns their response, submit it again as the next revision; a withdrawn
 * admission is "not found" to them.
 *
 * Staff record the answers of a Respondent who cannot sign in with `submitOnBehalf`, in an
 * identified collection that allows it; the response is stored the same way and names the means and
 * who recorded it.
 *
 * A `person` item is answered with a Person the Respondent finds through `admissionPeople`, the
 * directory search of the people port; on saving, every Person answer must name a Person the port
 * knows.
 */
import { type SQL, and, asc, desc, eq, max, ne, or } from 'drizzle-orm';
import { authorize, linkedPersonOf } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, newId, randomId } from '../ids';
import { type PersonMatch, people } from '../people-port';
import { Instant, TimeZone, today } from '../time';
import { type About, aboutColumns, aboutIs, aboutOf } from './about';
import { type AnswerRow, type AnswerValue, type LocalizedText, type QuestionnaireDefinition, answerRows } from './domain/definition';
import { findCollection, personOf } from './collections';
import { type DraftView, deleteDraft, draftOf, writeDraft } from './drafts';
import { admissionKind, responseKind } from './kinds';
import type { AnswerReader } from './reading';
import { sealAnswers } from './release';
import {
  type AdmissionState, type IdentityMode, ON_BEHALF_MEANS, type OnBehalfMeans, type Protocol, answer, collection, participation, questionnaireVersion, response,
  responseDraft, responseReturn,
} from './schema';
import { loadVersion } from './versions';

const MAX_NOTE_LENGTH = 1000;

/** An open admission of the viewer, as the For me list shows it. */
export interface AdmissionSummary {
  readonly id: Id;
  readonly title: LocalizedText;
  readonly description: LocalizedText | null;
  readonly identityMode: IdentityMode;
  /** What the admission is about, for the owning area to name it on the page. */
  readonly about: About | null;
  /** Visible questions. */
  readonly questions: number;
}

/** One of the viewer's admissions with what the renderer needs to answer it. */
export interface AdmissionToAnswer {
  readonly id: Id;
  readonly state: AdmissionState;
  /** Whether the collection still takes answers. */
  readonly open: boolean;
  readonly identityMode: IdentityMode;
  /**
   * The anonymous protocol, which the promise shown before the questions names: `survey` or
   * `rater_group`; `null` for an identified or confidential collection.
   */
  readonly protocol: Protocol | null;
  /** The smallest group whose results are shown, for the promise of an anonymous collection. */
  readonly minGroupSize: number;
  readonly about: About | null;
  /** The version's definition, without its hidden items and options. */
  readonly definition: QuestionnaireDefinition;
  /** The saved, unsent answers to resume from (never in an anonymous collection). */
  readonly draft: DraftView | null;
  /** Why the last response was handed back, while it waits for a new revision. */
  readonly returned: { readonly reason: string; readonly returnedAt: Instant } | null;
}

/** The Host User the viewer is, or the one a machine principal acts as. */
function viewerUserId(ctx: OperationContext): string | null {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null;
}

function notFound(): HuvelaError {
  return new HuvelaError('not_found', { params: { subject: 'questionnaire_admission' } });
}

/** The admissions that are the viewer's: admitted under their Host User, or under the Person linked to it. */
async function viewerCondition(ctx: OperationContext, viewer: string): Promise<SQL> {
  const personId = await linkedPersonOf(ctx);
  return personId ? or(eq(participation.hostUserId, viewer), eq(participation.personId, personId))! : eq(participation.hostUserId, viewer);
}

/** The viewer's admission, or "not found" for anyone else's, so its existence is not revealed. */
async function viewerAdmission(ctx: OperationContext, admissionId: Id, options: { lock?: boolean } = {}) {
  const viewer = viewerUserId(ctx);
  if (viewer === null) throw notFound();
  const query = ctx.tx.select().from(participation)
    .where(and(
      eq(participation.organizationId, ctx.organization.id),
      eq(participation.id, admissionId),
      ne(participation.state, 'withdrawn'),
      await viewerCondition(ctx, viewer),
    ));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound();
  return row;
}

/**
 * Refuses the Person answers that name nobody the people port knows, each on its item, as
 * `answerRows` refuses an unfitting answer.
 */
async function checkPeople(ctx: OperationContext, definition: QuestionnaireDefinition, rows: readonly AnswerRow[]): Promise<void> {
  const personItems = new Set(definition.items.filter(item => item.type === 'person').map(item => item.id));
  const named = rows.filter(row => personItems.has(row.item) && row.text !== null);
  if (named.length === 0) return;
  const known = await people(ctx).displayNames(ctx, { personIds: [...new Set(named.map(row => row.text as Id))], purpose: 'everyday' });
  const unknown = named.filter(row => !known.has(row.text as Id));
  if (unknown.length === 0) return;
  throw new HuvelaError('invalid_input', {
    i18nKey: 'huvela.questionnaire.errors.answers_invalid',
    message: 'Some answers are missing or do not fit their question',
    details: { issues: unknown.map(row => ({ path: ['answers', row.item], message: 'A Person of this Organization' })) },
  });
}

/** A Person the viewer may name in an answer: their id and everyday name. */
export interface PersonOption {
  readonly personId: Id;
  readonly displayName: string;
}

/**
 * People matching `text` (two letters at least) whom the viewer may name in a `person` item of
 * one of their admissions: the people port's directory search, at most 20. Another person's
 * admission, or an item that is not a visible Person item, is "not found".
 */
export const admissionPeople = defineQuery('questionnaire.admissionPeople', async (ctx, input: {
  admissionId: Id;
  item: string;
  text: string;
}): Promise<readonly PersonOption[]> => {
  const admission = await viewerAdmission(ctx, input.admissionId);
  const target = await findCollection(ctx, admission.collectionId);
  const version = await loadVersion(ctx, target.versionId);
  if (!version.definition.items.some(item => item.id === input.item && item.type === 'person' && !item.hidden)) {
    throw new HuvelaError('not_found', { params: { subject: 'questionnaire_item' } });
  }
  const text = input.text.trim();
  if (text.length < 2) return [];
  let matches: readonly PersonMatch[];
  try {
    matches = await people(ctx).search(ctx, { text, on: today(ctx.clock, TimeZone.utc), limit: 20 });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  }
  return matches.map(match => ({ personId: match.personId, displayName: match.displayName }));
});

/** What a Respondent may see of a definition: no hidden item, no hidden option. */
function visiblePart(definition: QuestionnaireDefinition): QuestionnaireDefinition {
  return {
    ...definition,
    items: definition.items
      .filter(item => !item.hidden)
      .map(item => ('options' in item ? { ...item, options: item.options.filter(option => !option.hidden) } : item)),
  };
}

/** The viewer's admissions that still wait for an answer, oldest first. */
export const myAdmissions = defineQuery('questionnaire.myAdmissions', async (ctx): Promise<AdmissionSummary[]> => {
  const viewer = viewerUserId(ctx);
  if (viewer === null) return [];
  const rows = await ctx.tx.select({
    id: participation.id,
    identityMode: collection.identityMode,
    aboutKind: participation.aboutKind,
    aboutId: participation.aboutId,
    definition: questionnaireVersion.definition,
  })
    .from(participation)
    .innerJoin(collection, and(eq(collection.organizationId, participation.organizationId), eq(collection.id, participation.collectionId)))
    .innerJoin(questionnaireVersion, and(eq(questionnaireVersion.organizationId, collection.organizationId), eq(questionnaireVersion.id, collection.versionId)))
    .where(and(
      eq(participation.organizationId, ctx.organization.id),
      await viewerCondition(ctx, viewer),
      eq(participation.state, 'admitted'),
      eq(collection.state, 'open'),
    ))
    .orderBy(asc(participation.createdAt), asc(participation.id));
  return rows.map(row => ({
    id: row.id,
    title: row.definition.title,
    description: row.definition.description ?? null,
    identityMode: row.identityMode,
    about: aboutOf(row),
    questions: row.definition.items.filter(item => !item.hidden).length,
  }));
});

/** One of the viewer's admissions, with the questions to answer. */
export const admissionToAnswer = defineQuery('questionnaire.admissionToAnswer', async (ctx, input: { admissionId: Id }): Promise<AdmissionToAnswer> => {
  const admission = await viewerAdmission(ctx, input.admissionId);
  const [target] = await ctx.tx.select().from(collection)
    .where(and(eq(collection.organizationId, ctx.organization.id), eq(collection.id, admission.collectionId)));
  const version = await loadVersion(ctx, target!.versionId);
  const anonymous = target!.identityMode === 'anonymous';
  return {
    id: admission.id,
    state: admission.state,
    open: target!.state === 'open',
    identityMode: target!.identityMode,
    protocol: target!.protocol,
    minGroupSize: target!.minGroupSize,
    about: aboutOf(admission),
    definition: visiblePart(version.definition),
    draft: anonymous ? null : await draftOf(ctx, admission.id),
    returned: anonymous || admission.state !== 'admitted' ? null : await lastReturn(ctx, admission.collectionId, personOf(admission), aboutOf(admission)),
  };
});

/** The responses of one Respondent to a collection about one subject (or none): their revisions. */
export function revisionsOf(collectionId: Id, personId: Id, about: About | null): SQL {
  return and(
    eq(response.collectionId, collectionId),
    eq(response.respondentPersonId, personId),
    aboutIs({ kind: response.aboutKind, id: response.aboutId }, about),
  )!;
}

/** The return of a Respondent's latest revision, if it was handed back. */
async function lastReturn(ctx: OperationContext, collectionId: Id, personId: Id, about: About | null) {
  const [latest] = await ctx.tx.select({ reason: responseReturn.reason, returnedAt: responseReturn.createdAt })
    .from(response)
    .innerJoin(responseReturn, and(eq(responseReturn.organizationId, response.organizationId), eq(responseReturn.responseId, response.id)))
    .where(and(eq(response.organizationId, ctx.organization.id), revisionsOf(collectionId, personId, about)))
    .orderBy(desc(response.revision))
    .limit(1);
  return latest ?? null;
}

/** An open collection of the viewer's admission, or `collection_closed`. */
async function openCollectionOf(ctx: OperationContext, collectionId: Id) {
  const [target] = await ctx.tx.select().from(collection)
    .where(and(eq(collection.organizationId, ctx.organization.id), eq(collection.id, collectionId)))
    .for('share');
  if (target!.state !== 'open') {
    throw new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.questionnaire.errors.collection_closed', message: 'The collection is closed' });
  }
  return target!;
}

function alreadyAnswered(): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: 'huvela.questionnaire.errors.already_answered', message: 'This admission was already answered' });
}

/**
 * Saves the viewer's unsent answers to one of their admissions, so that they resume on any
 * device: `answers` replace the draft whole, each value checked against its item as on
 * submission, nothing required yet. `expectedVersion` is the draft's version as last read (0 when
 * there is none); a save from a stale copy is a `version_conflict`. Refused in an anonymous
 * collection (its drafts stay on the device), on an answered admission and in a closed collection.
 * The draft is deleted on submission, or after 30 days without a save.
 */
export const saveDraftAnswers = defineCommand('questionnaire.saveDraft', async (ctx, input: {
  admissionId: Id;
  answers: Readonly<Record<string, AnswerValue>>;
  expectedVersion: number;
}): Promise<DraftView & { readonly admissionId: Id }> => {
  const admission = await viewerAdmission(ctx, input.admissionId, { lock: true });
  if (admission.state === 'answered') throw alreadyAnswered();
  const target = await openCollectionOf(ctx, admission.collectionId);
  if (target.identityMode === 'anonymous') {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.questionnaire.errors.no_anonymous_drafts',
      message: 'Drafts of an anonymous collection stay on the device',
    });
  }
  const version = await loadVersion(ctx, target.versionId);
  await checkPeople(ctx, version.definition, answerRows(version.definition, input.answers, { draft: true }));
  const answers = Object.fromEntries(Object.entries(input.answers).filter(([, value]) => value !== null));
  const { id, draft } = await writeDraft(ctx, admission.id, answers, input.expectedVersion);
  await recordAuditEvent(ctx, { action: 'questionnaire.draft.saved', subject: { kind: admissionKind, id: admission.id, personId: personOf(admission) },
    changes: [{ table: responseDraft, id, fields: [responseDraft.answers, responseDraft.savedAt, responseDraft.version] }] });
  return { admissionId: admission.id, ...draft };
});

/** The revision a Respondent's next response to a collection about a subject takes: 1, or one more than their last. */
async function nextRevision(ctx: OperationContext, collectionId: Id, personId: Id, about: About | null): Promise<number> {
  const [last] = await ctx.tx.select({ revision: max(response.revision) }).from(response)
    .where(and(eq(response.organizationId, ctx.organization.id), revisionsOf(collectionId, personId, about)));
  return (last?.revision ?? 0) + 1;
}

/** The first instant of the day `instant` falls on (UTC). */
const dayOf = (instant: Instant) => Instant.parse(`${instant.slice(0, 10)}T00:00:00.000Z`);

/** Who recorded an answer on behalf of its Respondent, and how they received it. */
interface OnBehalfEntry {
  readonly means: OnBehalfMeans;
  readonly recordedBy: string;
  readonly note: string | null;
}

type AdmissionRow = typeof participation.$inferSelect;

/**
 * Stores the answers of an admission as its next response, marks it answered and deletes its
 * draft: the one path for answers sent by the Respondent and recorded on their behalf. Returns
 * the response's id, which never leaves the module for an anonymous collection; a survey's
 * answers go to its sealed buffer (`sealAnswers`), and there is no response at all (`null`).
 */
async function storeResponse(ctx: CommandContext, admission: AdmissionRow, answers: Readonly<Record<string, AnswerValue>>, onBehalf: OnBehalfEntry | null) {
  if (admission.state === 'answered') throw alreadyAnswered();
  const target = await openCollectionOf(ctx, admission.collectionId);
  const version = await loadVersion(ctx, target.versionId);
  const rows = answerRows(version.definition, answers);
  await checkPeople(ctx, version.definition, rows);
  const markAnswered = () => ctx.tx.update(participation)
    .set({ state: 'answered', groupValues: null })
    .where(eq(participation.id, admission.id));

  if (target.protocol === 'survey') {
    await sealAnswers(ctx, target, admission.groupValues ?? {}, rows);
    await markAnswered();
    return { responseId: null, revision: 1, identityMode: target.identityMode };
  }

  const organizationId = ctx.organization.id;
  const anonymous = target.identityMode === 'anonymous';
  const personId = personOf(admission);
  // Anonymous responses are never returned, so they are always the first revision.
  // An admission to an anonymous collection is never about a subject (`admitRespondent`).
  const about = anonymous ? null : aboutOf(admission);
  const revision = anonymous ? 1 : await nextRevision(ctx, target.id, personId, about);
  // Anonymous: a random id and the collection's opening day, the same for every response.
  const stamp = anonymous ? { createdAt: dayOf(target.createdAt) } : {};
  const nextId = anonymous ? randomId : newId;
  const responseId = nextId();
  await ctx.tx.insert(response).values({
    id: responseId,
    organizationId,
    collectionId: target.id,
    identityMode: target.identityMode,
    versionId: version.id,
    respondentPersonId: anonymous ? null : personId,
    groupValues: admission.groupValues ?? {},
    revision,
    ...aboutColumns(about),
    onBehalfMeans: onBehalf?.means ?? null,
    onBehalfRecordedBy: onBehalf?.recordedBy ?? null,
    onBehalfNote: onBehalf?.note ?? null,
    ...stamp,
  });
  if (rows.length > 0) {
    await ctx.tx.insert(answer).values(rows.map(row => ({
      id: nextId(),
      organizationId,
      responseId,
      itemId: version.itemIds.get(row.item)!,
      numberValue: row.number,
      optionKey: row.option,
      textValue: row.text,
      ...stamp,
    })));
  }
  await markAnswered();
  if (!anonymous) await deleteDraft(ctx, admission.id);
  return { responseId, revision, identityMode: target.identityMode };
}

/**
 * Stores the viewer's answers to one of their admissions, once. Refused when it was already
 * answered or its collection is closed; `invalid_input` names every missing or unfitting answer.
 */
export const submitAnswers = defineCommand('questionnaire.submit', async (ctx, input: {
  admissionId: Id;
  answers: Readonly<Record<string, AnswerValue>>;
}): Promise<{ readonly admissionId: Id; readonly identityMode: IdentityMode }> => {
  const admission = await viewerAdmission(ctx, input.admissionId, { lock: true });
  const { responseId, identityMode } = await storeResponse(ctx, admission, input.answers, null);
  const personId = personOf(admission);
  if (identityMode === 'anonymous' || responseId === null) {
    // Who answered is not a secret (participation records it); which response is theirs is.
    await recordAuditEvent(ctx, { action: 'questionnaire.admission.answered', subject: { kind: admissionKind, id: admission.id, personId } });
  }
  else {
    await recordAuditEvent(ctx, { action: 'questionnaire.response.submitted', subject: { kind: responseKind, id: responseId, personId } });
  }
  return { admissionId: admission.id, identityMode };
});

function onBehalfRefusal(rule: string, message: string): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: `huvela.questionnaire.errors.${rule}`, message });
}

function invalid(path: string, message: string): never {
  throw new HuvelaError('invalid_input', { message, details: { issues: [{ path: [path], message }] } });
}

/** The note of an answer recorded on behalf: trimmed, at most 1,000 characters, none when empty. */
function onBehalfNoteOf(note: string | null | undefined): string | null {
  if (note === null || note === undefined) return null;
  if (typeof note !== 'string') invalid('note', 'A note is text');
  const trimmed = note.trim();
  if (trimmed.length > MAX_NOTE_LENGTH) invalid('note', `A note of at most ${MAX_NOTE_LENGTH} characters`);
  return trimmed.length === 0 ? null : trimmed;
}

/** The Host User who records, or the machine principal. */
function recorderOf(ctx: OperationContext): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
}

/**
 * Records the answers of a Respondent who cannot answer in the app (a candidate, a plant worker,
 * a pre-hire), taken on paper, by phone or in person, as their admission's response: the same
 * checks, revisions and draft disposal as `submitAnswers`, and the response names the means, who
 * recorded it and the note in every read. Allowed only in an identified collection that declared
 * `onBehalfCapability` when it opened, to an actor whom the access module allows to write under
 * that Permission, for the collection's classes, about `subject` (default: the Respondent; the
 * area names the candidate of a scorecard, with the relationship or Legal Entity it knows).
 * Refused for a withdrawn admission (`not_found`), an answered one and a closed collection.
 */
export const submitOnBehalf = defineCommand('questionnaire.submitOnBehalf', async (ctx, input: {
  admissionId: Id;
  answers: Readonly<Record<string, AnswerValue>>;
  means: OnBehalfMeans;
  note?: string | null;
  subject?: AnswerReader['subject'];
}): Promise<{ readonly admissionId: Id; readonly responseId: Id; readonly revision: number }> => {
  if (!(ON_BEHALF_MEANS as readonly string[]).includes(input.means)) invalid('means', `One of ${ON_BEHALF_MEANS.join(', ')}`);
  const note = onBehalfNoteOf(input.note);
  const [admission] = await ctx.tx.select().from(participation)
    .where(and(
      eq(participation.organizationId, ctx.organization.id),
      eq(participation.id, input.admissionId),
      ne(participation.state, 'withdrawn'),
    ))
    .for('update');
  if (!admission) throw notFound();
  const target = await findCollection(ctx, admission.collectionId);
  if (target.identityMode !== 'identified') {
    throw onBehalfRefusal('on_behalf_identified_only', 'Only an identified collection takes answers recorded on behalf of a Respondent');
  }
  if (target.onBehalfCapability === null) {
    throw onBehalfRefusal('on_behalf_not_declared', 'This collection takes no answers recorded on behalf of a Respondent');
  }
  const personId = personOf(admission);
  await authorize(ctx, {
    capability: target.onBehalfCapability,
    subject: input.subject ?? { personId },
    classes: [...new Set([target.answerClass, target.participationClass])],
  });
  const stored = await storeResponse(ctx, admission, input.answers, { means: input.means, recordedBy: recorderOf(ctx), note });
  // An identified collection always stores a response.
  const responseId = stored.responseId!;
  await recordAuditEvent(ctx, {
    action: 'questionnaire.response.recorded_on_behalf',
    subject: { kind: responseKind, id: responseId, personId },
    changes: [{
      table: response,
      id: responseId,
      fields: note === null ? [{ column: response.onBehalfMeans, to: input.means }] : [{ column: response.onBehalfMeans, to: input.means }, response.onBehalfNote],
    }],
  });
  return { admissionId: admission.id, responseId, revision: stored.revision };
});
