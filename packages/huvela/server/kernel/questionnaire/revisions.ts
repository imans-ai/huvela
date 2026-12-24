/**
 * What the owning area does with the admissions and responses of a collection after they exist.
 * The engine checks no Permission
 * here; the area calls these under its own.
 *
 * - `returnResponse` hands an identified response back to its Respondent with a reason. The
 *   response is kept, no longer effective; the admission waits for an answer again, with the
 *   returned answers as its draft; the Respondent's next submission is the next revision.
 * - `discardResponse` deletes every revision and the draft of a Respondent (consent withdrawn)
 *   and withdraws their admission. Responses and answers are immutable, so the deletion runs on
 *   the audit kernel's disposal path. Anonymous answers cannot be found per person and are never
 *   discarded.
 * - `withdrawAdmission` takes back an admission nobody answered.
 * - `responseHistory` lists a Respondent's revisions, for the owning area, to a reader who holds
 *   the collection's Data Classes.
 *
 * A Respondent admitted about several subjects has one admission and one line of revisions per
 * subject; `about` names which, and none means the admission about no subject.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { recordAuditEvent, underDisposal } from '../audit';
import { HuvelaError } from '../errors';
import { type CommandContext, defineCommand, defineQuery } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { type About, aboutIs, aboutOf, parseAbout } from './about';
import { revisionsOf } from './answering';
import type { AnswerValue, QuestionnaireDefinition } from './domain/definition';
import { findCollection, personOf } from './collections';
import { deleteDraft, writeDraft } from './drafts';
import { admissionKind, responseKind } from './kinds';
import { type AnswerReader, mayReadAnswers } from './reading';
import { type RecordedOnBehalf, answersOf, noIndividualResults, storedResponses } from './results';
import { type AdmissionState, answer, participation, response, responseDraft, responseReturn } from './schema';
import { loadVersion } from './versions';

const MAX_REASON_LENGTH = 1000;

/** One revision of a Respondent's response, as the owning area reviews it. */
export interface ResponseRevision {
  readonly id: Id;
  readonly revision: number;
  readonly submittedAt: Instant;
  /** Whether this is the revision results count (at most one; none while a return waits). */
  readonly effective: boolean;
  readonly returned: { readonly reason: string; readonly returnedAt: Instant } | null;
  /** Set when staff recorded this revision on the Respondent's behalf (`submitOnBehalf`). */
  readonly onBehalf: RecordedOnBehalf | null;
  readonly answers: Readonly<Record<string, AnswerValue>>;
}

function reasonOf(reason: string): string {
  const trimmed = typeof reason === 'string' ? reason.trim() : '';
  if (trimmed.length === 0 || trimmed.length > MAX_REASON_LENGTH) {
    throw new HuvelaError('invalid_input', {
      message: `A reason of 1 to ${MAX_REASON_LENGTH} characters`,
      details: { issues: [{ path: ['reason'], message: `A reason of 1 to ${MAX_REASON_LENGTH} characters` }] },
    });
  }
  return trimmed;
}

function refusal(rule: string, message: string): HuvelaError {
  return new HuvelaError('domain_rule_violated', { i18nKey: `huvela.questionnaire.errors.${rule}`, message });
}

const admissionNotFound = () => new HuvelaError('not_found', { params: { subject: 'questionnaire_admission' } });

/** The admission of a Person to a collection about a subject (or none), locked, or `not_found`. */
async function admissionOf(ctx: CommandContext, collectionId: Id, personId: Id, about: About | null) {
  const [row] = await ctx.tx.select().from(participation)
    .where(and(
      eq(participation.organizationId, ctx.organization.id),
      eq(participation.collectionId, collectionId),
      eq(participation.personId, personId),
      aboutIs({ kind: participation.aboutKind, id: participation.aboutId }, about),
    ))
    .for('update');
  if (!row) throw admissionNotFound();
  return row;
}

/** The ids of a Respondent's responses to a collection about a subject (or none), every revision. */
async function revisionIds(ctx: CommandContext, collectionId: Id, personId: Id, about: About | null): Promise<Id[]> {
  const rows = await ctx.tx.select({ id: response.id }).from(response)
    .where(and(eq(response.organizationId, ctx.organization.id), revisionsOf(collectionId, personId, about)));
  return rows.map(row => row.id);
}

/**
 * Hands a Respondent's effective response to an open identified collection back to them, with a
 * reason they see. The response stays as an earlier revision; their admission waits for an
 * answer again, with the returned answers as its draft, and their next submission is the next
 * revision. Refused for a response already returned (only the effective one can be), outside an
 * identified collection and once the collection has closed.
 */
export const returnResponse = defineCommand('questionnaire.returnResponse', async (ctx, input: {
  responseId: Id;
  reason: string;
}): Promise<{ readonly responseId: Id; readonly admissionId: Id; readonly revision: number }> => {
  const reason = reasonOf(input.reason);
  const [head] = await ctx.tx.select().from(response)
    .where(and(eq(response.organizationId, ctx.organization.id), eq(response.id, input.responseId)));
  if (!head) throw new HuvelaError('not_found', { params: { subject: 'questionnaire_response' } });
  if (head.identityMode !== 'identified') throw refusal('return_identified_only', 'Only a response of an identified collection can be returned');
  const target = await findCollection(ctx, head.collectionId, { lock: 'share' });
  if (target.state !== 'open') throw refusal('collection_closed', 'The collection is closed');
  const admission = await admissionOf(ctx, head.collectionId, head.respondentPersonId!, aboutOf(head));
  const [returned] = await ctx.tx.select({ id: responseReturn.id }).from(responseReturn)
    .where(and(eq(responseReturn.organizationId, ctx.organization.id), eq(responseReturn.responseId, head.id)));
  if (returned || admission.state !== 'answered') throw refusal('already_returned', 'This response was already returned');

  const [savedReturn] = await ctx.tx.insert(responseReturn).values({ organizationId: ctx.organization.id, responseId: head.id, reason }).returning({ id: responseReturn.id });
  await ctx.tx.update(participation)
    .set({ state: 'admitted', groupValues: head.groupValues })
    .where(eq(participation.id, admission.id));
  const version = await loadVersion(ctx, head.versionId);
  const [stored] = await storedResponses(ctx, head.collectionId, { responseId: head.id });
  await deleteDraft(ctx, admission.id);
  const { id: draftId } = await writeDraft(ctx, admission.id, answersOf(version.definition, stored?.answers ?? []), 0);
  await recordAuditEvent(ctx, {
    action: 'questionnaire.response.returned',
    subject: { kind: responseKind, id: head.id, personId: personOf(admission) },
    reason,
    changes: [
      { table: responseReturn, id: savedReturn!.id, fields: [responseReturn.responseId, responseReturn.reason] },
      { table: responseDraft, id: draftId, fields: [responseDraft.answers, responseDraft.savedAt, responseDraft.version] },
    ],
  });
  return { responseId: head.id, admissionId: admission.id, revision: head.revision };
});

/**
 * Deletes every revision and the draft of a Person's responses to an identified or confidential
 * collection about one subject (`about`; none: the admission about no subject), open or closed
 * (consent withdrawn), and withdraws that admission, so they are gone from every read and
 * aggregate and the Person is not asked again. Returns how many revisions were deleted. Refused
 * in an anonymous collection, where no answer can be found per person, and for an admission
 * already withdrawn.
 */
export const discardResponse = defineCommand('questionnaire.discardResponse', async (ctx, input: {
  collectionId: Id;
  personId: Id;
  about?: About | null;
  reason: string;
}): Promise<{ readonly admissionId: Id; readonly discarded: number }> => {
  const reason = reasonOf(input.reason);
  const about = parseAbout(input.about);
  const target = await findCollection(ctx, input.collectionId, { lock: 'share' });
  if (target.identityMode === 'anonymous') {
    throw refusal('anonymous_not_per_person', 'Answers to an anonymous collection cannot be found per person');
  }
  const admission = await admissionOf(ctx, target.id, input.personId, about);
  if (admission.state === 'withdrawn') throw refusal('admission_withdrawn', 'This admission was already withdrawn');

  await deleteDraft(ctx, admission.id);
  const ids = await revisionIds(ctx, target.id, personOf(admission), about);
  if (ids.length > 0) {
    const organizationId = ctx.organization.id;
    await underDisposal(ctx, async (tx) => {
      await tx.delete(answer).where(and(eq(answer.organizationId, organizationId), inArray(answer.responseId, ids)));
      await tx.delete(responseReturn).where(and(eq(responseReturn.organizationId, organizationId), inArray(responseReturn.responseId, ids)));
      await tx.delete(response).where(and(eq(response.organizationId, organizationId), inArray(response.id, ids)));
    });
  }
  await ctx.tx.update(participation)
    .set({ state: 'withdrawn', groupValues: null })
    .where(eq(participation.id, admission.id));
  await recordAuditEvent(ctx, {
    action: 'questionnaire.response.discarded',
    subject: { kind: admissionKind, id: admission.id, personId: personOf(admission) },
    reason,
  });
  return { admissionId: admission.id, discarded: ids.length };
});

/**
 * Takes back an admission nobody answered, in any identity mode: its Respondent no longer sees
 * it, cannot answer it, and it no longer counts as admitted. Its draft is deleted. Refused for
 * an admission that was answered (even if its response was returned since), one already
 * withdrawn, and once the collection has closed.
 */
export const withdrawAdmission = defineCommand('questionnaire.withdrawAdmission', async (ctx, input: {
  admissionId: Id;
  reason: string;
}): Promise<{ readonly id: Id; readonly collectionId: Id; readonly personId: Id; readonly state: AdmissionState }> => {
  const reason = reasonOf(input.reason);
  const [current] = await ctx.tx.select().from(participation)
    .where(and(eq(participation.organizationId, ctx.organization.id), eq(participation.id, input.admissionId)))
    .for('update');
  if (!current) throw admissionNotFound();
  if (current.state === 'withdrawn') throw refusal('admission_withdrawn', 'This admission was already withdrawn');
  const target = await findCollection(ctx, current.collectionId, { lock: 'share' });
  if (target.state !== 'open') throw refusal('collection_closed', 'The collection is closed');
  const answered = current.state === 'answered'
    || (target.identityMode !== 'anonymous' && (await revisionIds(ctx, target.id, personOf(current), aboutOf(current))).length > 0);
  if (answered) throw refusal('admission_answered', 'An answered admission cannot be withdrawn');

  await deleteDraft(ctx, current.id);
  await ctx.tx.update(participation)
    .set({ state: 'withdrawn', groupValues: null })
    .where(eq(participation.id, current.id));
  await recordAuditEvent(ctx, {
    action: 'questionnaire.admission.withdrawn',
    subject: { kind: admissionKind, id: current.id, personId: personOf(current) },
    changes: [{ table: participation, id: current.id, fields: [{ column: participation.state, from: 'admitted', to: 'withdrawn' }] }],
    reason,
  });
  return { id: current.id, collectionId: current.collectionId, personId: personOf(current), state: 'withdrawn' };
});

/**
 * Every revision of a Person's response to an identified collection about one subject (`about`;
 * none: about no subject), oldest first, for the owning area. A reader no rule covers for the
 * collection's Data Classes gets none.
 */
export const responseHistory = defineQuery('questionnaire.responseHistory', async (ctx, input: {
  collectionId: Id;
  personId: Id;
  about?: About | null;
  reader: AnswerReader;
}): Promise<ResponseRevision[]> => {
  const about = parseAbout(input.about);
  const target = await findCollection(ctx, input.collectionId);
  if (target.identityMode !== 'identified') throw noIndividualResults(target.identityMode);
  if (!await mayReadAnswers(ctx, target, input.reader)) return [];
  const heads = await ctx.tx.select({
    id: response.id,
    revision: response.revision,
    versionId: response.versionId,
    submittedAt: response.createdAt,
    reason: responseReturn.reason,
    returnedAt: responseReturn.createdAt,
  }).from(response)
    .leftJoin(responseReturn, and(eq(responseReturn.organizationId, response.organizationId), eq(responseReturn.responseId, response.id)))
    .where(and(eq(response.organizationId, ctx.organization.id), revisionsOf(target.id, input.personId, about)))
    .orderBy(asc(response.revision));
  const stored = new Map((await storedResponses(ctx, target.id, { respondents: [input.personId], allRevisions: true, about })).map(entry => [entry.id, entry]));
  const definitions = new Map<Id, QuestionnaireDefinition>();
  const revisions: ResponseRevision[] = [];
  for (const head of heads) {
    const definition = definitions.get(head.versionId) ?? (await loadVersion(ctx, head.versionId)).definition;
    definitions.set(head.versionId, definition);
    revisions.push({
      id: head.id,
      revision: head.revision,
      submittedAt: head.submittedAt,
      effective: head.returnedAt === null,
      returned: head.reason !== null && head.returnedAt !== null ? { reason: head.reason, returnedAt: head.returnedAt } : null,
      onBehalf: stored.get(head.id)?.onBehalf ?? null,
      answers: answersOf(definition, stored.get(head.id)?.answers ?? []),
    });
  }
  return revisions;
});
