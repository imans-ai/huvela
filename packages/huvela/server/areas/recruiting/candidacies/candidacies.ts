/**
 * Candidacies: a Person on an Opening, moved through its stages by a person, closed with an outcome
 * and a reason, reopened with a reason, with notes, withdrawals and the past hire.
 *
 * - `candidateDuplicates` and `addCandidacy`: a recruiter-entered candidate is a Person at once
 *   (the Person Source `recruiting.candidate`, without any people capability), after the people
 *   area's duplicate proposals, which name only Persons the recruiter reaches; nothing attaches by
 *   itself. Or an existing Person (a proposal the recruiter recognised, an employee). One Candidacy
 *   per Person per Opening, ever.
 * - `moveCandidacy`, `closeCandidacy`, `reopenCandidacy`, `recordWithdrawal`: the guards of
 *   `domain/model.ts`; a close starts the 90-day operational window of the Candidacy's own
 *   selection record, a reopen stops it.
 * - `addNote`, `retractNote`: append-only notes; a retraction keeps the note.
 * - `recordPastHire`: links an existing relationship as the hire (migration, the demo), consuming a
 *   Slot, without the hand-over.
 *
 * Each command checks its Permission and reach, writes its audit event and, outside confidential
 * Openings, its event.
 */
import { and, eq, isNull, max } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { endPurpose, retentionStateOf } from '../../../kernel/privacy';
import { cancel, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { createPersonFromSource, personSourceDuplicates } from '../../people';
import type { CloseOutcome, ReasonClass } from '../configuration/domain/model';
import { closeReasons, type CloseReasonView } from '../configuration/close-reasons';
import { actorId, groupErrors, text } from '../configuration/errors';
import { recruitingToday } from '../configuration/kinds';
import { type OpeningRow, type StageRow, currentMembers, findOpening, liveStages } from '../openings/openings';
import { isFilled } from '../requisitions/domain/slots';
import { slotsOf } from '../requisitions/requisitions';
import { consumeSlot, reserveSlot } from '../requisitions/slots';
import { contentOf, currentCvs, profilesOf } from '../talent/profile';
import { type CandidacyRow, managedCandidacy, reachedCandidacy, requireManager } from './access';
import {
  CANDIDACY_ORIGINS, type CandidacyOrigin, MAX_TEXT, NOTE_VISIBILITIES, type NoteVisibility, type TransitionEvent, WITHDRAWAL_MEANS, type WithdrawalMeans, closeCheck,
  mayWriteNote, moveCheck, reopenCheck,
} from './domain/model';
import { ensureDigest } from './digest';
import { candidacyClosed, candidacyCreated, candidacyReopened } from './events';
import { endFlags } from './flags';
import { CANDIDATE_SOURCE, OPERATIONAL_WINDOW_DAYS, SELECTION_ACTIVITY, candidacyKind, candidacyNoteKind, selectionWindowEndWork } from './kinds';
import { advancedCandidacies } from './ports';
import { recruitingCandidacy, recruitingCandidacyNote, recruitingCandidacySubmission, recruitingCandidacyTransition } from './schema';

const { refuse, notFound } = groupErrors('candidacies');

export interface CandidacyResult {
  readonly id: Id;
  readonly personId: Id;
  readonly openingId: Id;
  readonly number: number;
  readonly state: CandidacyRow['state'];
  readonly stageId: Id;
  readonly outcome: CloseOutcome | null;
  readonly version: number;
}

export interface MoveResult extends CandidacyResult {
  /** A backward move or a skip is made, and said. */
  readonly warning: 'backward' | 'skip' | null;
}

/** What a write may say of where it comes from: the bulk operation it is an item of. */
export interface WriteOptions {
  readonly bulkOperationId?: Id | null;
}

const resultOf = (row: CandidacyRow): CandidacyResult => ({
  id: row.id,
  personId: row.personId,
  openingId: row.openingId,
  number: row.number,
  state: row.state,
  stageId: row.stageId,
  outcome: row.outcome,
  version: row.version,
});

const subjectOf = (row: Pick<CandidacyRow, 'id' | 'personId' | 'legalEntityId'>) => ({ kind: candidacyKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId });
const eventSubject = (row: Pick<CandidacyRow, 'id'>) => ({ kind: candidacyKind, id: row.id });

// ---------------------------------------------------------------------------------------------
// Facts

interface OpeningFacts {
  readonly opening: OpeningRow;
  readonly stages: readonly StageRow[];
  readonly filled: boolean;
}

async function openingFacts(ctx: OperationContext, openingId: Id, options: { lock?: boolean } = {}): Promise<OpeningFacts> {
  const opening = await findOpening(ctx, openingId, options);
  const stages = await liveStages(ctx, [opening.id]);
  const filled = isFilled(await slotsOf(ctx, [opening.requisitionId]));
  return { opening, stages, filled };
}

/** Whether an Opening takes moves into a stage that is not closure. */
const takesMoves = (facts: OpeningFacts) => (facts.opening.state === 'open' || facts.opening.state === 'paused') && !facts.filled;

const stageIndex = (facts: OpeningFacts, stageId: Id): number | null => {
  const index = facts.stages.findIndex(stage => stage.id === stageId);
  return index === -1 ? null : index;
};

async function updateCandidacy(ctx: CommandContext, row: CandidacyRow, values: Partial<typeof recruitingCandidacy.$inferInsert>): Promise<CandidacyRow> {
  const [updated] = await ctx.tx.update(recruitingCandidacy).set({ ...values, version: row.version + 1 })
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, row.id))).returning();
  return updated!;
}

interface TransitionInput {
  readonly event: TransitionEvent;
  readonly from?: StageRow | null;
  readonly to?: StageRow | null;
  readonly toIndex?: number | null;
  readonly outcome?: CloseOutcome | null;
  readonly closeReasonId?: Id | null;
  readonly reason?: string | null;
  readonly means?: WithdrawalMeans | null;
  readonly warning?: 'backward' | 'skip' | null;
  /** The bulk operation the transition is part of. */
  readonly bulkOperationId?: Id | null;
}

/** Appends a transition and returns its id, which the command's audit event names. */
async function writeTransition(ctx: CommandContext, candidacy: CandidacyRow, opening: OpeningRow, input: TransitionInput): Promise<Id> {
  const [row] = await ctx.tx.insert(recruitingCandidacyTransition).values({
    organizationId: ctx.organization.id,
    candidacyId: candidacy.id,
    event: input.event,
    at: ctx.clock.now(),
    actor: actorId(ctx),
    fromStageId: input.from?.id ?? null,
    fromKind: input.from?.kind ?? null,
    toStageId: input.to?.id ?? null,
    toKind: input.to?.kind ?? null,
    toOrdinal: input.toIndex ?? null,
    pipelineRevision: opening.pipelineRevision,
    outcome: input.outcome ?? null,
    closeReasonId: input.closeReasonId ?? null,
    reason: input.reason ?? null,
    means: input.means ?? null,
    warning: input.warning ?? null,
    bulkOperationId: input.bulkOperationId ?? null,
  }).returning({ id: recruitingCandidacyTransition.id });
  return row!.id;
}

function longText(value: string | null, field: string): string | null {
  if (value !== null && value.length > MAX_TEXT) throw refuse('invalid_input', 'text_too_long', [field]);
  return value;
}

// --------------------------------------------------------------------------------------------- The
// operational window of the selection record (ADR 0072)

const windowKey = (candidacyId: Id) => `selection-window:${candidacyId}`;

async function startWindow(ctx: CommandContext, row: CandidacyRow): Promise<void> {
  await schedule(ctx, selectionWindowEndWork, {
    subject: eventSubject(row),
    key: windowKey(row.id),
    due: { date: LocalDate.addDays(recruitingToday(ctx), OPERATIONAL_WINDOW_DAYS), timeZone: TimeZone.utc },
    payload: { candidacyId: row.id },
  });
}

/**
 * Due work: when a closed Candidacy's operational window has ended, its own selection record
 * becomes retained-restricted, and another Candidacy of the same Person is not touched. Superseded
 * work (a reopened Candidacy) does nothing.
 */
export async function onSelectionWindowEnd(ctx: CommandContext, candidacyId: Id): Promise<void> {
  const [row] = await ctx.tx.select().from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.id, candidacyId)));
  if (!row || row.state !== 'closed' || row.closedAt === null) return;
  const today = recruitingToday(ctx);
  const ends = LocalDate.addDays(Instant.inZone(row.closedAt, TimeZone.utc).date, OPERATIONAL_WINDOW_DAYS);
  if (LocalDate.isBefore(today, ends)) return;
  const record = { activity: SELECTION_ACTIVITY, legalEntityId: row.legalEntityId, personId: row.personId, instance: { kind: candidacyKind, id: row.id } };
  if ((await retentionStateOf(ctx, record)).state !== 'active') return;
  await endPurpose(ctx, { ...record, anchor: ends });
}

// ---------------------------------------------------------------------------------------------
// Adding a candidate

export interface NewCandidate {
  /** The legal name as given; pre-admission corrects it from documents. */
  readonly legalName: string;
  readonly email?: string | null;
  readonly phone?: string | null;
}

export interface AddCandidacyInput {
  readonly openingId: Id;
  /** An existing Person: a duplicate the recruiter recognised, an employee. */
  readonly personId?: Id | null;
  /** A new Person, created under the recruiting Person Source. */
  readonly person?: NewCandidate | null;
  /** The recruiter saw the duplicate proposals and keeps this a new Person. */
  readonly duplicatesReviewed?: boolean;
  readonly origin?: CandidacyOrigin | null;
  readonly source?: string | null;
  /** The stage it enters; default the `application` stage (`sourcing` for a sourced person, when the Opening has one). */
  readonly stageId?: Id | null;
}

const contactOf = (person: NewCandidate) => ({
  ...(text(person.email) ? { personal_email: { personalEmail: text(person.email) } } : {}),
  ...(text(person.phone) ? { personal_phone: { personalPhone: text(person.phone) } } : {}),
});

/** The Opening a recruiter adds candidates to, with its stages; `not_found` when outside their Grants and confidential. */
async function managedOpening(ctx: OperationContext, openingId: Id, options: { lock?: boolean } = {}): Promise<OpeningFacts> {
  const facts = await openingFacts(ctx, openingId, options);
  await requireManager(ctx, { personId: null, legalEntityId: facts.opening.legalEntityId, unitId: facts.opening.unitId, confidential: facts.opening.confidential }, 'opening');
  return facts;
}

/** The duplicate proposals for a candidate about to be added: Persons the recruiter reaches, and whether a contact matches someone they cannot open. */
export const candidateDuplicates = defineQuery('recruiting.candidateDuplicates', async (ctx, input: { openingId: Id } & NewCandidate) => {
  const facts = await managedOpening(ctx, input.openingId);
  if (!text(input.legalName)) return { candidates: [], unreachableMatch: false };
  return personSourceDuplicates(ctx, { source: CANDIDATE_SOURCE, identity: { legalName: input.legalName.trim() }, contact: contactOf(input), legalEntityId: facts.opening.legalEntityId });
});

function entryStage(facts: OpeningFacts, input: AddCandidacyInput): StageRow {
  if (input.stageId) {
    const stage = facts.stages.find(item => item.id === input.stageId);
    if (!stage) throw refuse('invalid_input', 'stage_not_of_opening', ['stageId']);
    if (stage.kind === 'offer') throw refuse('domain_rule_violated', 'offer_needs_decision', ['stageId']);
    return stage;
  }
  const sourcing = input.origin === 'sourced' ? facts.stages.find(item => item.kind === 'sourcing') : undefined;
  const stage = sourcing ?? facts.stages.find(item => item.kind === 'application');
  if (!stage) throw refuse('domain_rule_violated', 'no_application_stage');
  return stage;
}

/**
 * Adds a Candidacy with its first submission and transition; the command and the demo come here.
 * `trusted` (the demo only) skips the check that the actor runs the Opening, as the other groups'
 * demo writes do; the Person is still created under the actor's Grant.
 */
export async function writeCandidacy(ctx: CommandContext, input: AddCandidacyInput & { readonly id?: Id; readonly newPersonId?: Id }, options: {
  trusted?: boolean;
  application?: { readonly personId: Id; readonly postingVersionId: Id; readonly admissionId: Id | null; readonly submissionId: Id };
} = {}): Promise<CandidacyRow> {
  const facts = options.trusted || options.application ? await openingFacts(ctx, input.openingId, { lock: true }) : await managedOpening(ctx, input.openingId, { lock: true });
  const { opening } = facts;
  if (opening.state !== 'open') throw refuse('domain_rule_violated', 'opening_not_open');
  if (facts.filled) throw refuse('domain_rule_violated', 'opening_filled');
  if (input.origin && !(CANDIDACY_ORIGINS as readonly string[]).includes(input.origin)) throw refuse('invalid_input', 'origin_invalid', ['origin']);
  const stage = entryStage(facts, input);
  let personId: Id;
  if (options.application) {
    personId = options.application.personId;
  }
  else if (input.personId) {
    const known = await people(ctx).displayNames(ctx, { personIds: [input.personId], purpose: 'everyday' });
    if (!known.has(input.personId)) throw notFound('person');
    if (input.personId === await linkedPersonOf(ctx)) throw refuse('no_access', 'own_candidacy');
    personId = input.personId;
  }
  else if (input.person && text(input.person.legalName)) {
    const identity = { legalName: input.person.legalName.trim() };
    const contact = contactOf(input.person);
    if (!input.duplicatesReviewed) {
      const proposals = await personSourceDuplicates(ctx, { source: CANDIDATE_SOURCE, identity, contact, legalEntityId: opening.legalEntityId });
      if (proposals.candidates.length > 0 || proposals.unreachableMatch) {
        throw refuse('domain_rule_violated', 'duplicates_to_review', null, { count: proposals.candidates.length });
      }
    }
    const created = await createPersonFromSource(ctx, { source: CANDIDATE_SOURCE, identity, contact, legalEntityId: opening.legalEntityId, ...(input.newPersonId ? { id: input.newPersonId } : {}) });
    personId = created.person.id;
  }
  else {
    throw refuse('invalid_input', 'person_required', ['person', 'legalName']);
  }
  if (!options.trusted && !options.application) await requireManager(ctx, { personId, legalEntityId: opening.legalEntityId, unitId: opening.unitId, confidential: opening.confidential }, 'opening');
  const [taken] = await ctx.tx.select({ id: recruitingCandidacy.id }).from(recruitingCandidacy).where(and(
    eq(recruitingCandidacy.organizationId, ctx.organization.id),
    eq(recruitingCandidacy.openingId, opening.id),
    eq(recruitingCandidacy.personId, personId),
    isNull(recruitingCandidacy.foldedIntoId),
  ));
  if (taken) throw refuse('domain_rule_violated', 'already_a_candidate', ['personId']);
  const [last] = await ctx.tx.select({ number: max(recruitingCandidacy.number) }).from(recruitingCandidacy)
    .where(and(eq(recruitingCandidacy.organizationId, ctx.organization.id), eq(recruitingCandidacy.openingId, opening.id)));
  const now = ctx.clock.now();
  const [row] = await ctx.tx.insert(recruitingCandidacy).values({
    ...(input.id ? { id: input.id } : {}),
    organizationId: ctx.organization.id,
    openingId: opening.id,
    personId,
    legalEntityId: opening.legalEntityId,
    unitId: opening.unitId,
    number: (last?.number ?? 0) + 1,
    origin: input.origin ?? 'sourced',
    source: longText(text(input.source), 'source'),
    stageId: stage.id,
    stageEnteredAt: now,
    createdBy: actorId(ctx),
  }).returning();
  const [profile] = await profilesOf(ctx, [personId]);
  const cv = profile ? (await currentCvs(ctx, [profile])).get(profile.id) ?? null : null;
  const [submission] = await ctx.tx.insert(recruitingCandidacySubmission).values({
    ...(options.application ? { id: options.application.submissionId, postingVersionId: options.application.postingVersionId, admissionId: options.application.admissionId } : {}),
    organizationId: ctx.organization.id,
    candidacyId: row!.id,
    number: 1,
    at: now,
    cvDocumentId: cv?.documentId ?? null,
    cvVersionId: cv?.versionId ?? null,
    profile: profile ? contentOf(profile) : null,
    recordedBy: actorId(ctx),
  }).returning({ id: recruitingCandidacySubmission.id });
  const transition = await writeTransition(ctx, row!, opening, { event: 'created', to: stage, toIndex: stageIndex(facts, stage.id) });
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.created',
    subject: subjectOf(row!),
    changes: [
      { table: recruitingCandidacy, id: row!.id, fields: [{ column: recruitingCandidacy.openingId, to: opening.id }, { column: recruitingCandidacy.stageId, to: stage.id }, recruitingCandidacy.origin] },
      { table: recruitingCandidacySubmission, id: submission!.id, fields: [recruitingCandidacySubmission.number] },
      { table: recruitingCandidacyTransition, id: transition, fields: [recruitingCandidacyTransition.event] },
    ],
  });
  const lead = (await currentMembers(ctx, [opening.id])).find(member => member.role === 'recruiter' && member.lead);
  if (lead) await ensureDigest(ctx, { personId: lead.personId, legalEntityId: opening.legalEntityId });
  if (!opening.confidential) {
    await publish(ctx, candidacyCreated, {
      subject: eventSubject(row!),
      legalEntityId: row!.legalEntityId,
      data: { candidacyId: row!.id, openingId: opening.id, personId, legalEntityId: row!.legalEntityId, origin: row!.origin },
    });
  }
  return row!;
}

/** Adds a candidate to an Opening: an existing Person or a new one, after the duplicate proposals. */
export const addCandidacy = defineCommand('recruiting.addCandidacy', async (ctx, input: AddCandidacyInput): Promise<CandidacyResult> =>
  resultOf(await writeCandidacy(ctx, input)));

// ---------------------------------------------------------------------------------------------
// Moving, closing, reopening

/** Moves a Candidacy to a live stage of its Opening, after the guards (send the version last read). */
export async function writeMove(ctx: CommandContext, row: CandidacyRow, input: { stageId: Id; reason?: string | null }, options: WriteOptions = {}): Promise<MoveResult> {
  const facts = await openingFacts(ctx, row.openingId, { lock: true });
  const from = facts.stages.find(stage => stage.id === row.stageId) ?? null;
  const to = facts.stages.find(stage => stage.id === input.stageId) ?? null;
  const advanced = to?.kind === 'offer' ? (await advancedCandidacies(ctx, [row.id])).has(row.id) : false;
  const check = moveCheck({
    state: row.state,
    openingTakesMoves: takesMoves(facts),
    from: { id: row.stageId, kind: from?.kind ?? 'application', index: from ? stageIndex(facts, from.id) : null },
    to: { id: input.stageId, kind: to?.kind ?? 'application', index: to ? stageIndex(facts, to.id) : null },
    advanceDecided: advanced,
  });
  if (!check.ok) throw refuse('domain_rule_violated', check.rule, check.rule === 'stage_retired' || check.rule === 'same_stage' ? ['stageId'] : null);
  const reason = longText(text(input.reason), 'reason');
  const updated = await updateCandidacy(ctx, row, { stageId: to!.id, stageEnteredAt: ctx.clock.now() });
  const transition = await writeTransition(ctx, updated, facts.opening, { event: 'moved', from, to, toIndex: stageIndex(facts, to!.id), reason, warning: check.warning, bulkOperationId: options.bulkOperationId ?? null });
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.moved',
    subject: subjectOf(row),
    ...(reason ? { reason } : {}),
    changes: [
      { table: recruitingCandidacy, id: row.id, fields: [{ column: recruitingCandidacy.stageId, from: row.stageId, to: to!.id }] },
      { table: recruitingCandidacyTransition, id: transition, fields: [recruitingCandidacyTransition.event] },
    ],
  });
  return { ...resultOf(updated), warning: check.warning };
}

export const moveCandidacy = defineCommand('recruiting.moveCandidacy', async (ctx, input: { id: Id; stageId: Id; reason?: string | null }): Promise<MoveResult> =>
  writeMove(ctx, await managedCandidacy(ctx, input.id), input));

interface CloseInput {
  readonly reasonId?: Id | null;
  readonly note?: string | null;
  readonly closedBy?: 'organization' | 'candidate';
  readonly means?: WithdrawalMeans | null;
}

async function reasonFor(ctx: OperationContext, input: CloseInput, outcome?: CloseOutcome): Promise<CloseReasonView> {
  const reasons = await closeReasons(ctx);
  if (input.reasonId) {
    const reason = reasons.find(item => item.id === input.reasonId);
    if (!reason) throw refuse('invalid_input', 'reason_unknown', ['reasonId']);
    if (outcome && reason.outcome !== outcome) throw refuse('invalid_input', 'reason_outcome_mismatch', ['reasonId']);
    return reason;
  }
  if (!outcome) throw refuse('invalid_input', 'reason_required', ['reasonId']);
  // A withdrawal without a chosen reason: the candidate withdrew.
  const fallback = reasons.find(item => item.active && item.outcome === outcome && item.code === 'withdrew')
    ?? reasons.find(item => item.active && item.outcome === outcome && item.reasonClass === 'candidate');
  if (!fallback) throw refuse('invalid_input', 'reason_required', ['reasonId']);
  return fallback;
}

const closedByOf = (reasonClass: ReasonClass) => (reasonClass === 'candidate' ? 'candidate' as const : 'organization' as const);

/** Closes a Candidacy with a reason after the guards; starts its operational window. */
export async function writeClose(ctx: CommandContext, row: CandidacyRow, input: CloseInput, outcome?: CloseOutcome, options: WriteOptions = {}): Promise<CandidacyResult> {
  const reason = await reasonFor(ctx, input, outcome);
  const note = longText(text(input.note), 'note');
  const check = closeCheck({ state: row.state, reason: { outcome: reason.outcome, active: reason.active, requiresNote: reason.requiresNote, code: reason.code }, note });
  if (!check.ok) throw refuse(check.rule === 'note_required' ? 'invalid_input' : 'domain_rule_violated', check.rule, check.rule === 'note_required' ? ['note'] : null);
  if (input.means && !(WITHDRAWAL_MEANS as readonly string[]).includes(input.means)) throw refuse('invalid_input', 'means_invalid', ['means']);
  const facts = await openingFacts(ctx, row.openingId);
  const closedBy = input.closedBy ?? closedByOf(reason.reasonClass);
  const flags = await endFlags(ctx, row);
  const updated = await updateCandidacy(ctx, row, { ...flags, state: 'closed', outcome: reason.outcome, closeReasonId: reason.id, closeNote: note, closedBy, closedAt: ctx.clock.now() });
  await writeTransition(ctx, updated, facts.opening, { event: 'closed', outcome: reason.outcome, closeReasonId: reason.id, means: input.means ?? null, bulkOperationId: options.bulkOperationId ?? null });
  await startWindow(ctx, updated);
  await recordAuditEvent(ctx, {
    action: closedBy === 'candidate' ? 'recruiting.candidacy.withdrawn' : 'recruiting.candidacy.closed',
    subject: subjectOf(row),
    changes: [{
      table: recruitingCandidacy,
      id: row.id,
      fields: [
        { column: recruitingCandidacy.state, from: 'active', to: 'closed' },
        { column: recruitingCandidacy.outcome, to: reason.outcome },
        { column: recruitingCandidacy.closeReasonId, to: reason.id },
        recruitingCandidacy.closeNote,
      ],
    }],
  });
  if (!facts.opening.confidential) {
    await publish(ctx, candidacyClosed, {
      subject: eventSubject(row),
      legalEntityId: row.legalEntityId,
      data: { candidacyId: row.id, openingId: row.openingId, personId: row.personId, legalEntityId: row.legalEntityId, outcome: reason.outcome, reasonClass: reason.reasonClass },
    });
  }
  return resultOf(updated);
}

/** Closes a Candidacy with a close reason (never `hired`), and a note where the reason asks for one. */
export const closeCandidacy = defineCommand('recruiting.closeCandidacy', async (ctx, input: { id: Id; reasonId: Id; note?: string | null }): Promise<CandidacyResult> =>
  writeClose(ctx, await managedCandidacy(ctx, input.id), input));

/** Records a withdrawal the candidate reported by phone or message: closed as withdrawn on the candidate's initiative. */
export const recordWithdrawal = defineCommand('recruiting.recordWithdrawal', async (ctx, input: { id: Id; means: WithdrawalMeans; reasonId?: Id | null; note?: string | null }): Promise<CandidacyResult> => {
  if (!(WITHDRAWAL_MEANS as readonly string[]).includes(input.means)) throw refuse('invalid_input', 'means_invalid', ['means']);
  return writeClose(ctx, await managedCandidacy(ctx, input.id), { ...input, closedBy: 'candidate' }, 'withdrawn');
});

/** Reopens a closed Candidacy of a live Opening with a reason; it returns to the stage it left, or the application stage. */
export async function writeReopen(ctx: CommandContext, row: CandidacyRow, input: { reason: string }): Promise<CandidacyResult> {
  const facts = await openingFacts(ctx, row.openingId);
  const reason = longText(text(input.reason), 'reason');
  const check = reopenCheck({ state: row.state, outcome: row.outcome, openingLive: facts.opening.state === 'open' || facts.opening.state === 'paused', reason });
  if (!check.ok) throw refuse(check.rule === 'reason_required' ? 'invalid_input' : 'domain_rule_violated', check.rule, check.rule === 'reason_required' ? ['reason'] : null);
  const stage = facts.stages.find(item => item.id === row.stageId) ?? facts.stages.find(item => item.kind === 'application') ?? facts.stages[0]!;
  const updated = await updateCandidacy(ctx, row, {
    state: 'active',
    outcome: null,
    closeReasonId: null,
    closeNote: null,
    closedBy: null,
    closedAt: null,
    cannotInformReason: null,
    cannotInformAt: null,
    stageId: stage.id,
    stageEnteredAt: ctx.clock.now(),
  });
  await writeTransition(ctx, updated, facts.opening, { event: 'reopened', to: stage, toIndex: stageIndex(facts, stage.id), reason });
  await cancel(ctx, selectionWindowEndWork, { key: windowKey(row.id) });
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.reopened',
    subject: subjectOf(row),
    reason: reason!,
    changes: [{ table: recruitingCandidacy, id: row.id, fields: [{ column: recruitingCandidacy.state, from: 'closed', to: 'active' }, { column: recruitingCandidacy.outcome, from: row.outcome, to: null }] }],
  });
  if (!facts.opening.confidential) {
    await publish(ctx, candidacyReopened, {
      subject: eventSubject(row),
      legalEntityId: row.legalEntityId,
      data: { candidacyId: row.id, openingId: row.openingId, personId: row.personId, legalEntityId: row.legalEntityId },
    });
  }
  return resultOf(updated);
}

export const reopenCandidacy = defineCommand('recruiting.reopenCandidacy', async (ctx, input: { id: Id; reason: string }): Promise<CandidacyResult> =>
  writeReopen(ctx, await managedCandidacy(ctx, input.id), input));

// --------------------------------------------------------------------------------------------- The
// past hire

/**
 * Records that the Candidacy's Person was hired into an existing relationship (another system's
 * hire, the demo story's pre-hire): an accepted offer's id is reserved on the Candidacy, a Slot of
 * the requisition is consumed and `hired` is written, without the hand-over. The relationship must
 * be the same Person's at the Opening's Legal Entity.
 */
export async function writePastHire(ctx: CommandContext, row: CandidacyRow, input: { relationshipId: Id; reason: string }): Promise<CandidacyResult> {
  const why = longText(text(input.reason), 'reason');
  if (why === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'candidacy_closed');
  const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!employment) throw refuse('invalid_input', 'relationship_unknown', ['relationshipId']);
  if (employment.personId !== row.personId) throw refuse('invalid_input', 'relationship_of_another_person', ['relationshipId']);
  if (employment.legalEntityId !== row.legalEntityId) throw refuse('invalid_input', 'relationship_of_another_entity', ['relationshipId']);
  const facts = await openingFacts(ctx, row.openingId);
  const reason = (await closeReasons(ctx)).find(item => item.active && item.outcome === 'hired' && item.code === 'hired')
    ?? (await closeReasons(ctx)).find(item => item.active && item.outcome === 'hired');
  if (!reason) throw refuse('domain_rule_violated', 'no_hired_reason');
  const offerId = newId();
  const slotId = await reserveSlot(ctx, { requisitionId: facts.opening.requisitionId, offerId });
  await consumeSlot(ctx, { slotId, offerId });
  const updated = await updateCandidacy(ctx, row, {
    ...(await endFlags(ctx, row)),
    state: 'closed',
    outcome: 'hired',
    closeReasonId: reason.id,
    pastHireReason: why,
    hiredRelationshipId: input.relationshipId,
    pastHireOfferId: offerId,
    closedBy: 'organization',
    closedAt: ctx.clock.now(),
  });
  await writeTransition(ctx, updated, facts.opening, { event: 'past_hire', outcome: 'hired', closeReasonId: reason.id, reason: why });
  await startWindow(ctx, updated);
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.past_hire_recorded',
    subject: subjectOf(row),
    reason: why,
    changes: [{ table: recruitingCandidacy, id: row.id, fields: [{ column: recruitingCandidacy.outcome, to: 'hired' }, { column: recruitingCandidacy.hiredRelationshipId, to: input.relationshipId }] }],
  });
  if (!facts.opening.confidential) {
    await publish(ctx, candidacyClosed, {
      subject: eventSubject(row),
      legalEntityId: row.legalEntityId,
      data: { candidacyId: row.id, openingId: row.openingId, personId: row.personId, legalEntityId: row.legalEntityId, outcome: 'hired', reasonClass: reason.reasonClass },
    });
  }
  return resultOf(updated);
}

export const recordPastHire = defineCommand('recruiting.recordPastHire', async (ctx, input: { id: Id; relationshipId: Id; reason: string }): Promise<CandidacyResult> =>
  writePastHire(ctx, await managedCandidacy(ctx, input.id), input));

/** The offer owns the Slot and hand-over; the Candidacy owns its history and retention clock. */
export async function recordOfferHire(ctx: CommandContext, row: CandidacyRow, relationshipId: Id): Promise<void> {
  if (row.state !== 'active') throw refuse('domain_rule_violated', 'candidacy_closed');
  const facts = await openingFacts(ctx, row.openingId);
  const reason = (await closeReasons(ctx)).find(item => item.active && item.outcome === 'hired');
  if (!reason) throw refuse('domain_rule_violated', 'no_hired_reason');
  const updated = await updateCandidacy(ctx, row, {
    ...(await endFlags(ctx, row)),
    state: 'closed', outcome: 'hired', closeReasonId: reason.id, hiredRelationshipId: relationshipId,
    closedBy: 'organization', closedAt: ctx.clock.now(),
  });
  const transitionId = await writeTransition(ctx, updated, facts.opening, { event: 'closed', outcome: 'hired', closeReasonId: reason.id });
  await startWindow(ctx, updated);
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.hired', subject: subjectOf(row),
    changes: [{ table: recruitingCandidacy, id: row.id, fields: [{ column: recruitingCandidacy.outcome, to: 'hired' }] },
      { table: recruitingCandidacyTransition, id: transitionId, fields: [recruitingCandidacyTransition.event] }],
  });
}

export async function undoOfferHire(ctx: CommandContext, row: CandidacyRow, reason: string): Promise<void> {
  const opening = await findOpening(ctx, row.openingId);
  const updated = await updateCandidacy(ctx, row, {
    state: 'active', outcome: null, closeReasonId: null, closedBy: null, closedAt: null, hiredRelationshipId: null,
  });
  const transitionId = await writeTransition(ctx, updated, opening, { event: 'hire_cancelled', reason });
  await cancel(ctx, selectionWindowEndWork, { key: windowKey(row.id) });
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy.hire_cancelled', subject: subjectOf(row),
    changes: [{ table: recruitingCandidacy, id: row.id, fields: [{ column: recruitingCandidacy.outcome, from: 'hired', to: null }] },
      { table: recruitingCandidacyTransition, id: transitionId, fields: [recruitingCandidacyTransition.event] }],
  });
}

// ---------------------------------------------------------------------------------------------
// Notes

export interface NoteResult {
  readonly id: Id;
  readonly candidacyId: Id;
  readonly visibility: NoteVisibility;
  readonly retracted: boolean;
}

/** Adds a note to a Candidacy: a member of its team or a recruiter whose Grant runs it; `recruiters` notes are the recruiters' own. */
export const addNote = defineCommand('recruiting.addNote', async (ctx, input: { candidacyId: Id; body: string; visibility: NoteVisibility }): Promise<NoteResult> => {
  const reached = await reachedCandidacy(ctx, input.candidacyId);
  if (reached.granted) {
    const facts = await openingFacts(ctx, reached.row.openingId);
    await requireManager(ctx, { personId: reached.row.personId, legalEntityId: reached.row.legalEntityId, unitId: reached.row.unitId, confidential: facts.opening.confidential }, 'candidacy');
  }
  if (!(NOTE_VISIBILITIES as readonly string[]).includes(input.visibility)) throw refuse('invalid_input', 'visibility_invalid', ['visibility']);
  if (!mayWriteNote(reached.role, input.visibility)) throw refuse('no_access', 'recruiters_only_note', ['visibility']);
  const body = longText(text(input.body), 'body');
  if (body === null) throw refuse('invalid_input', 'body_required', ['body']);
  const [row] = await ctx.tx.insert(recruitingCandidacyNote).values({
    organizationId: ctx.organization.id,
    candidacyId: reached.row.id,
    author: actorId(ctx),
    authorPersonId: await linkedPersonOf(ctx),
    visibility: input.visibility,
    body,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy_note.added',
    subject: { kind: candidacyNoteKind, id: row!.id, personId: reached.row.personId, legalEntityId: reached.row.legalEntityId },
    changes: [{ table: recruitingCandidacyNote, id: row!.id, fields: [{ column: recruitingCandidacyNote.visibility, to: input.visibility }, recruitingCandidacyNote.body] }],
  });
  return { id: row!.id, candidacyId: row!.candidacyId, visibility: row!.visibility, retracted: false };
});

/** Retracts one's own note with a reason: it leaves the thread and is kept, marked, in the export. */
export const retractNote = defineCommand('recruiting.retractNote', async (ctx, input: { id: Id; reason: string }): Promise<NoteResult> => {
  const [note] = await ctx.tx.select().from(recruitingCandidacyNote)
    .where(and(eq(recruitingCandidacyNote.organizationId, ctx.organization.id), eq(recruitingCandidacyNote.id, input.id))).for('update');
  if (!note) throw notFound('candidacy_note');
  const reached = await reachedCandidacy(ctx, note.candidacyId);
  if (note.author !== actorId(ctx)) throw refuse('no_access', 'not_your_note');
  if (note.retractedAt !== null) throw refuse('domain_rule_violated', 'note_already_retracted');
  const reason = longText(text(input.reason), 'reason');
  if (reason === null) throw refuse('invalid_input', 'reason_required', ['reason']);
  await ctx.tx.update(recruitingCandidacyNote).set({ retractedAt: ctx.clock.now(), retractedBy: actorId(ctx), retractionReason: reason })
    .where(and(eq(recruitingCandidacyNote.organizationId, ctx.organization.id), eq(recruitingCandidacyNote.id, note.id)));
  await recordAuditEvent(ctx, {
    action: 'recruiting.candidacy_note.retracted',
    subject: { kind: candidacyNoteKind, id: note.id, personId: reached.row.personId, legalEntityId: reached.row.legalEntityId },
    reason,
    changes: [{ table: recruitingCandidacyNote, id: note.id, fields: [recruitingCandidacyNote.retractedAt] }],
  });
  return { id: note.id, candidacyId: note.candidacyId, visibility: note.visibility, retracted: true };
});
