/**
 * Chains (ADR 0014 item 5): a rehire, a transfer to another Legal Entity of the group, a succession
 * or a conversion is a new relationship linked to its predecessor, never the old one reopened.
 *
 * - The successor is drafted like any relationship (the core group's write path), for the same
 *   Person, with its own hire Movement and, when confirmed, a new Registration Number from its Legal
 *   Entity's series. Timelines and relationship documents are never copied; the Person, their
 *   documents and their Host User link simply continue.
 * - The predecessor is a relationship of the Organization or, when it is outside Huvela, a text.
 * - The chain rules run when the successor is drafted and again when it is confirmed (a check the
 *   core group calls before it allocates the number): the rules every chain follows, then the
 *   pack's `validateChain`, whose verdict is surfaced unchanged: `block` refuses, `warn` proceeds
 *   with the findings stored on the hire Movement's review.
 * - `recognised_service_from` is written with the hire (defaulting from the succession kind) and
 *   changed afterwards only by a Correction, which keeps the old value in the trail.
 */
import { and, eq, inArray, ne } from 'drizzle-orm';
import { authorize } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { findMovement } from '../../movements/engine/rows';
import { authorizeAboutRelationship } from '../core/access';
import type { RelationshipKind } from '../core/domain/traits';
import { CONTRACT_TERMS_GROUP, type ContractTermsFact, type ContractTermsInput } from '../core/fact-groups';
import { relationshipKind } from '../core/kinds';
import type { MovementRow } from '../core/movements';
import type { ChainLink, ChainVerdict, ConfirmationCheck, MovementReview, ReviewFinding } from '../core/ports';
import { type DraftResult, insertDraft } from '../core/relationships';
import { type RelationshipRow, findRelationship, updateRelationship } from '../core/rows';
import { SUCCESSION_KINDS, type SuccessionKind, peopleMovement, peopleRelationship } from '../core/schema';
import { relationshipPortFor } from '../core/serving';
import { contractTermsTimeline } from '../core/timelines';
import { type ChainIssue, type ChainPredecessor, chainIssues, defaultRecognisedService, recognisedServiceIssue, verdictFindings } from './domain/chains';
import { refuse } from './errors';

const CHAIN_KEY = 'huvela.people.relationships_chains.chain_rules';

/** What the chain rules said about a successor: the Organization-wide rules and the pack's verdict. */
export interface ChainCheck {
  readonly issues: readonly ChainIssue[];
  readonly verdict: ChainVerdict | null;
}

/** The predecessor as the rules read it, `end` replaced by a planned last day when a transfer decides it. */
const predecessorOf = (row: RelationshipRow, plannedEnd?: LocalDate | null): ChainPredecessor => ({
  personId: row.personId,
  legalEntityId: row.legalEntityId,
  kind: row.kind,
  recordState: row.recordState,
  start: row.startDate,
  end: plannedEnd ?? row.endDate,
  recognisedServiceFrom: row.recognisedServiceFrom,
});

/** A relationship as the pack's chain rule reads it, from its contract terms on `date`. */
async function linkOf(ctx: OperationContext, row: RelationshipRow, date: LocalDate, end: LocalDate | null, terms?: ContractTermsFact | null): Promise<ChainLink> {
  let fact = terms ?? null;
  if (fact === null) {
    const reading = await contractTermsTimeline.at(ctx, { subjectId: row.id, date: LocalDate.max(row.startDate, LocalDate.min(date, end ?? date)) });
    fact = reading.state === 'known' ? reading.value as unknown as ContractTermsFact : null;
  }
  return {
    kind: row.kind,
    category: fact?.workerCategory ?? row.kind,
    legalEntityId: row.legalEntityId,
    start: row.startDate,
    end,
    contractType: fact?.contractType ?? null,
    contractSubtype: fact?.contractSubtype ?? null,
    externalPartyId: fact?.externalPartyId ?? null,
  };
}

/** The contract terms a draft's hire Movement proposes. */
const proposedTerms = (movement: MovementRow): ContractTermsFact | (null) =>
  ((movement.changes as Record<string, unknown>)[CONTRACT_TERMS_GROUP] as ContractTermsFact | undefined) ?? null;

/** The hire Movement of a relationship that is still a draft (drafted, or pending on its own route). */
async function draftHire(ctx: OperationContext, relationshipId: Id): Promise<MovementRow | null> {
  const [row] = await ctx.tx.select().from(peopleMovement)
    .where(and(
      eq(peopleMovement.organizationId, ctx.organization.id),
      eq(peopleMovement.relationshipId, relationshipId),
      eq(peopleMovement.type, 'hire'),
      inArray(peopleMovement.state, ['draft', 'pending']),
    ))
    .limit(1);
  return row ?? null;
}

/**
 * Runs the chain rules for a successor: the Organization-wide rules (an error refuses), then the
 * pack serving the successor's Legal Entity (`block` refuses with the pack's first finding).
 * Returns what to store on the hire Movement.
 */
export async function checkChain(
  ctx: OperationContext,
  input: { kind: SuccessionKind; predecessor: RelationshipRow; plannedEnd?: LocalDate | null; successor: RelationshipRow; successorTerms: ContractTermsFact | null },
): Promise<ChainCheck> {
  const predecessor = predecessorOf(input.predecessor, input.plannedEnd);
  const issues = chainIssues(input.kind, predecessor, { legalEntityId: input.successor.legalEntityId, kind: input.successor.kind, start: input.successor.startDate });
  const error = issues.find(issue => issue.severity === 'error');
  if (error) throw refuse('domain_rule_violated', error.rule, null, { kind: input.kind });
  const entity = await getLegalEntity(ctx, { id: input.successor.legalEntityId });
  const { port } = relationshipPortFor(entity.country, input.successor.startDate);
  const before = await linkOf(ctx, input.predecessor, predecessor.end ?? input.successor.startDate, predecessor.end);
  const after = await linkOf(ctx, input.successor, input.successor.startDate, input.successor.endDate, input.successorTerms);
  const verdict = port.validateChain(before, after, input.successor.startDate);
  if (verdict.verdict === 'block') {
    const first = verdict.findings[0];
    throw refuse('domain_rule_violated', 'chain_blocked', null, first ? { because: first.labelKey } : {});
  }
  return { issues, verdict };
}

/** The chain's findings as review findings, appended to a draft hire Movement's review (and its pins). */
async function recordChainFindings(ctx: CommandContext, movement: MovementRow, check: ChainCheck): Promise<void> {
  const own: ReviewFinding[] = check.issues.map(issue => ({ code: `chain.${issue.rule}`, labelKey: `${CHAIN_KEY}.${issue.rule}` }));
  const pack = check.verdict ? verdictFindings(check.verdict) : { errors: [], warnings: [] };
  const warnings = [...own, ...pack.warnings];
  const used = check.verdict?.used ?? [];
  if (warnings.length === 0 && used.length === 0) return;
  const review = movement.review as MovementReview | null;
  const kept = (review?.warnings ?? []).filter(finding => !finding.code.startsWith('chain.') && !pack.warnings.some(item => item.code === finding.code));
  const next: MovementReview = {
    errors: review?.errors ?? [],
    warnings: [...kept, ...warnings],
    acceptances: review?.acceptances ?? [],
    documents: review?.documents ?? [],
    deadlines: review?.deadlines ?? [],
    statutory: review?.statutory ?? 'unsupported',
    used: [...(review?.used ?? []), ...used],
  };
  await ctx.tx.update(peopleMovement)
    .set({ review: next, pins: [...(movement.pins ?? []), ...used], version: movement.version + 1 })
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)));
}

/** Refuses a second successor: a chain is a line, one successor per predecessor. */
async function assertNoSuccessor(ctx: OperationContext, predecessorId: Id, except: Id | null): Promise<void> {
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.predecessorRelationshipId, predecessorId),
      ne(peopleRelationship.recordState, 'cancelled'),
      ...(except ? [ne(peopleRelationship.id, except)] : []),
    ))
    .limit(1);
  if (rows.length > 0) throw refuse('domain_rule_violated', 'predecessor_has_successor', ['predecessorRelationshipId']);
}

// ---------------------------------------------------------------------------------------------
// drafting a successor

export interface DraftSuccessorInput {
  /** A chosen id (the demo derives it from a story key); a new one otherwise. */
  readonly id?: Id | null;
  /** The predecessor in this Organization; or `externalPredecessor` when it is outside Huvela. */
  readonly predecessorRelationshipId?: Id | null;
  /** A predecessor outside Huvela, as text (an employer before the system, a company taken over). */
  readonly externalPredecessor?: string | null;
  /** The Person; taken from the predecessor when there is one, required with an external predecessor. */
  readonly personId?: Id | null;
  readonly successionKind: SuccessionKind;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  readonly contractTerms?: ContractTermsInput;
  readonly facts?: Readonly<Record<string, unknown>>;
  /** The seniority agreed; omitted: the succession kind's default (a transfer carries the predecessor's). `null`: none. */
  readonly recognisedServiceFrom?: LocalDate | null;
  readonly workEmail?: string | null;
  readonly workPhone?: string | null;
}

export interface SuccessorResult extends DraftResult {
  readonly chain: {
    readonly predecessorRelationshipId: Id | null;
    readonly externalPredecessor: string | null;
    readonly successionKind: SuccessionKind;
    readonly recognisedServiceFrom: LocalDate | null;
    /** The pack's verdict, unchanged; `null` for a predecessor outside Huvela. */
    readonly verdict: ChainVerdict | null;
    readonly issues: readonly ChainIssue[];
  };
}

/**
 * Drafts a relationship that follows a predecessor: a rehire, a group transfer, a succession or a
 * conversion. The record and its hire Movement are drafted through the core group's write path for
 * the predecessor's Person; the chain rules run (an error or a pack `block` refuses; warnings are
 * stored on the hire Movement); the chain columns and the recognised service are written. The
 * relationship is confirmed like any draft and gets a new Registration Number then.
 */
export const draftSuccessor = defineCommand('people.draftSuccessor', async (ctx, input: DraftSuccessorInput): Promise<SuccessorResult> => {
  const id = input.id ?? newId();
  const predecessor = input.predecessorRelationshipId ? await findRelationship(ctx, input.predecessorRelationshipId) : null;
  if (predecessor) await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: predecessor, classes: ['employment'] });
  const personId = predecessor?.personId ?? input.personId ?? null;
  if (personId === null) throw refuse('invalid_input', 'person_required', ['personId']);
  await authorize(ctx, { capability: 'huvela.people.manage', subject: { personId, relationshipId: id, legalEntityId: input.legalEntityId }, classes: ['employment'] });
  return insertSuccessor(ctx, { ...input, id });
});

/** Drafts a successor whose creation the caller authorized (the command above, a transfer, the demo). */
export async function insertSuccessor(
  ctx: CommandContext,
  input: DraftSuccessorInput & { readonly id: Id; readonly movementId?: Id | null; readonly plannedEnd?: LocalDate | null },
): Promise<SuccessorResult> {
  if (!(SUCCESSION_KINDS as readonly string[]).includes(input.successionKind)) throw refuse('invalid_input', 'unknown_succession_kind', ['successionKind']);
  const external = input.externalPredecessor?.trim() || null;
  if ((input.predecessorRelationshipId ? 1 : 0) + (external ? 1 : 0) !== 1) throw refuse('invalid_input', 'predecessor_required', ['predecessorRelationshipId']);
  const predecessor = input.predecessorRelationshipId ? await findRelationship(ctx, input.predecessorRelationshipId, { lock: true }) : null;
  if (predecessor && input.personId && input.personId !== predecessor.personId) throw refuse('invalid_input', 'person_differs', ['personId']);
  const personId = predecessor?.personId ?? input.personId;
  if (!personId) throw refuse('invalid_input', 'person_required', ['personId']);
  if (predecessor) await assertNoSuccessor(ctx, predecessor.id, null);
  const start = LocalDate.parse(input.start);
  const recognised = input.recognisedServiceFrom === undefined
    ? defaultRecognisedService(input.successionKind, predecessor ? predecessorOf(predecessor) : null)
    : input.recognisedServiceFrom === null ? null : LocalDate.parse(input.recognisedServiceFrom);
  const recognisedIssue = recognisedServiceIssue(recognised, start);
  if (recognisedIssue) throw refuse('invalid_input', recognisedIssue, ['recognisedServiceFrom']);

  const drafted = await insertDraft(ctx, {
    id: input.id,
    movementId: input.movementId ?? null,
    personId,
    legalEntityId: input.legalEntityId,
    kind: input.kind,
    start,
    ...(input.contractTerms ? { contractTerms: input.contractTerms } : {}),
    ...(input.facts ? { facts: input.facts } : {}),
    workEmail: input.workEmail ?? null,
    workPhone: input.workPhone ?? null,
  });
  const row = await findRelationship(ctx, drafted.relationship.id, { lock: true });
  const chained = await updateRelationship(ctx, row, {
    predecessorRelationshipId: predecessor?.id ?? null,
    externalPredecessor: external ? external.slice(0, 500) : null,
    successionKind: input.successionKind,
    recognisedServiceFrom: recognised,
  });
  const movement = await findMovement(ctx, drafted.movementId);
  const check = predecessor
    ? await checkChain(ctx, { kind: input.successionKind, predecessor, plannedEnd: input.plannedEnd ?? null, successor: chained, successorTerms: proposedTerms(movement) })
    : { issues: [], verdict: null };
  await recordChainFindings(ctx, movement, check);
  await recordAuditEvent(ctx, {
    action: 'people.relationship.chained',
    subject: { kind: relationshipKind, id: row.id, personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    changes: [{
      table: peopleRelationship,
      id: row.id,
      fields: [peopleRelationship.predecessorRelationshipId, peopleRelationship.externalPredecessor, peopleRelationship.successionKind, peopleRelationship.recognisedServiceFrom],
    }],
  });
  const warnings = [
    ...check.issues.filter(issue => issue.severity === 'warning').map(issue => ({ severity: 'warning' as const, group: 'chain', field: [], labelKey: `${CHAIN_KEY}.${issue.rule}` })),
    ...(check.verdict ? verdictFindings(check.verdict).warnings.map(finding => ({ severity: 'warning' as const, group: 'chain', field: finding.field ?? [], labelKey: finding.labelKey, ...(finding.params ? { params: finding.params } : {}) })) : []),
  ];
  return {
    ...drafted,
    relationship: { ...drafted.relationship, version: chained.version },
    findings: [...drafted.findings, ...warnings],
    chain: {
      predecessorRelationshipId: chained.predecessorRelationshipId,
      externalPredecessor: chained.externalPredecessor,
      successionKind: input.successionKind,
      recognisedServiceFrom: chained.recognisedServiceFrom,
      verdict: check.verdict,
      issues: check.issues,
    },
  };
}

/**
 * The check the core group runs when a draft is confirmed: for a relationship with a predecessor in
 * the Organization, the chain rules again (the predecessor may have changed since the draft; in a
 * transfer it has just ended by the same decision), refusing on an error or a pack `block` and
 * storing warnings on the hire Movement.
 */
export const chainConfirmationCheck: ConfirmationCheck = {
  id: 'relationships-chains.chain',
  async check(ctx, input) {
    const row = await findRelationship(ctx, input.relationshipId);
    if (!row.predecessorRelationshipId || !row.successionKind) return;
    const predecessor = await findRelationship(ctx, row.predecessorRelationshipId);
    const movement = await draftHire(ctx, row.id);
    const check = await checkChain(ctx, { kind: row.successionKind, predecessor, successor: row, successorTerms: movement ? proposedTerms(movement) : null });
    if (movement) await recordChainFindings(ctx, movement, check);
  },
};

// ---------------------------------------------------------------------------------------------
// Correction of a chain

export interface CorrectChainInput {
  readonly relationshipId: Id;
  /** A new predecessor in the Organization (`null` removes it); omitted: unchanged. */
  readonly predecessorRelationshipId?: Id | null;
  readonly externalPredecessor?: string | null;
  readonly successionKind?: SuccessionKind | null;
  /** The recognised service, corrected (`null`: none); omitted: unchanged. */
  readonly recognisedServiceFrom?: LocalDate | null;
  /** Why what was recorded is wrong. Required. */
  readonly reason: string;
}

/**
 * Corrects what a relationship records about its chain: the predecessor (a rehire recorded without
 * its first relationship, a migration), the succession kind, or `recognised_service_from` (the only
 * way it changes after the hire). The old values stay in the audit trail. The chain rules and the
 * pack run again for a predecessor in the Organization. Send the relationship's version.
 */
export const correctChain = defineCommand('people.correctChain', async (ctx, input: CorrectChainInput): Promise<RelationshipRow> => {
  const row = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: row, classes: ['employment'] });
  ctx.expectVersion(row.version);
  if (input.predecessorRelationshipId) {
    const predecessor = await findRelationship(ctx, input.predecessorRelationshipId);
    await authorizeAboutRelationship(ctx, { capability: 'huvela.people.manage', relationship: predecessor, classes: ['employment'] });
  }
  return applyChainCorrection(ctx, row, input);
});

/** Writes a chain Correction the caller authorized (the command above, the demo). */
export async function applyChainCorrection(ctx: CommandContext, row: RelationshipRow, input: Omit<CorrectChainInput, 'relationshipId'>): Promise<RelationshipRow> {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (row.recordState === 'cancelled') throw refuse('domain_rule_violated', 'relationship_cancelled');
  const predecessorId = input.predecessorRelationshipId === undefined ? row.predecessorRelationshipId : input.predecessorRelationshipId;
  const external = input.externalPredecessor === undefined ? row.externalPredecessor : input.externalPredecessor?.trim() || null;
  const kind = input.successionKind === undefined ? row.successionKind : input.successionKind;
  const recognised = input.recognisedServiceFrom === undefined ? row.recognisedServiceFrom : input.recognisedServiceFrom === null ? null : LocalDate.parse(input.recognisedServiceFrom);
  if (predecessorId && external) throw refuse('invalid_input', 'predecessor_required', ['predecessorRelationshipId']);
  if ((predecessorId || external) && !kind) throw refuse('invalid_input', 'succession_kind_required', ['successionKind']);
  if (predecessorId === row.id) throw refuse('invalid_input', 'own_predecessor', ['predecessorRelationshipId']);
  const recognisedIssue = recognisedServiceIssue(recognised, row.startDate);
  if (recognisedIssue) throw refuse('invalid_input', recognisedIssue, ['recognisedServiceFrom']);
  if (predecessorId && kind) {
    const predecessor = await findRelationship(ctx, predecessorId);
    if (predecessor.personId !== row.personId) throw refuse('invalid_input', 'person_differs', ['predecessorRelationshipId']);
    if (predecessorId !== row.predecessorRelationshipId) await assertNoSuccessor(ctx, predecessorId, row.id);
    await checkChain(ctx, { kind, predecessor, successor: row, successorTerms: null });
  }
  const values = {
    predecessorRelationshipId: predecessorId,
    externalPredecessor: external ? external.slice(0, 500) : null,
    successionKind: predecessorId || external ? kind : null,
    recognisedServiceFrom: recognised,
  };
  const fields = ([
    ['predecessorRelationshipId', peopleRelationship.predecessorRelationshipId],
    ['externalPredecessor', peopleRelationship.externalPredecessor],
    ['successionKind', peopleRelationship.successionKind],
    ['recognisedServiceFrom', peopleRelationship.recognisedServiceFrom],
  ] as const).filter(([key]) => row[key] !== values[key]);
  if (fields.length === 0) throw refuse('invalid_input', 'nothing_to_correct');
  const corrected = await updateRelationship(ctx, row, values);
  await recordAuditEvent(ctx, {
    action: 'people.relationship.chain_corrected',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason,
    changes: [{ table: peopleRelationship, id: row.id, fields: fields.map(([key, column]) => ({ column, from: row[key], to: values[key] })) }],
  });
  return corrected;
}
