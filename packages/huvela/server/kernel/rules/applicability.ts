/**
 * Applicability Decisions (ADR 0005, item 7): whether a Collective Agreement applies to everyone
 * working at an Establishment, or to one Employment Relationship (which then prevails over its
 * Establishment's). The Country Pack proposes; a person confirms, one by one or in bulk; only a
 * confirmed "applies" feeds the resolver. A decision is a Timeline per agreement and target, so it
 * is dated and kept: a proposal is never silently replaced and a confirmation supersedes the
 * proposal on the same dates.
 *
 * Asked again ("applicability needs re-confirmation") when:
 * - the employment context changes: a Movement of the people area that moves the relationship to
 *   another Establishment, or a relationship confirmed in a Legal Entity (a transfer between Legal
 *   Entities starts a new relationship). The people area publishes `people.movement.applied.v1` and
 *   `people.relationship.confirmed.v1`; a relationship's own decision whose Establishment no longer
 *   matches is proposed again from the effective date, and an Establishment the relationship
 *   arrives at gets a proposal if it has none;
 * - a renewal of an agreement arrives: proposing it brings its predecessor's targets.
 *
 * Hidden: the pack's proposer, the deterministic Timeline subject of each agreement and target,
 * access to relationship-level rows (their evidence is of the protected class), the restatement
 * of confirmed rows when a Clause Version retroacts, and the candidate source the resolver reads.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { PermissionCode } from '@imans/app-kit';
import { authorize, readWithAccess } from '../access';
import { recordAuditEvent } from '../audit';
import { portFor } from '../country';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { Id, defineSubjectKind, deterministicId } from '../ids';
import { defineEventType } from '../outbox';
import { people } from '../people-port';
import { employmentContext, listEstablishments, listLegalEntities } from '../structure';
import { LocalDate } from '../time';
import { type TimelineReading, type TimelineValue, type TimelineValueInput, defineTimeline } from '../timeline';
import {
  type RetroactiveApproval, agreementFacts, agreementsInForce, collectiveAgreementKind, findAgreement, refuseAgreement, scopeOf, termOf,
  todayForAgreement,
} from './agreements';
import {
  APPLICABILITY_OUTCOMES, type ApplicabilityOutcome, type DecisionReading, type DecisionTarget, type DecisionTrigger, type TermStatus,
  agreementCandidates, decisionFor, retroactiveRestatements, termStatus,
} from './domain/agreements';
import type { OfferedCandidate } from './domain/decide';
import { type AgreementRules, type ApplicabilityProposal, type ApplicabilityTarget, agreementsPort, defineRuleParameter, scopeCovering } from './ports';
import type { CandidateSource } from './registry';
import { applicabilityDecision, collectiveAgreement } from './schema';
import { reportResolutionWrite } from './stream';

export const applicabilityDecisionKind = defineSubjectKind('applicability_decision');

const MANAGE: PermissionCode = 'huvela.agreements.manage';
const CONFIRM: PermissionCode = 'huvela.agreements.confirm';
const VIEW: PermissionCode = 'huvela.agreements.view';

type DecisionRow = typeof applicabilityDecision.$inferSelect;
type DecisionFields = TimelineValueInput<typeof applicabilityDecision>;
type DecisionRead = TimelineValue<typeof applicabilityDecision>;
type AgreementRow = typeof collectiveAgreement.$inferSelect;

/** The Timeline subject of one agreement and one target. */
export function decisionSubject(agreementId: Id, target: DecisionTarget, targetId: Id): Id {
  return deterministicId('rules.applicability_decision', `${agreementId}:${target}:${targetId}`);
}

async function anchorsOf(ctx: OperationContext, subjectId: Id) {
  const [row] = await ctx.tx.select().from(applicabilityDecision)
    .where(and(eq(applicabilityDecision.organizationId, ctx.organization.id), eq(applicabilityDecision.subjectId, subjectId)))
    .limit(1);
  if (!row) return {};
  return {
    legalEntityId: row.legalEntityId,
    ...(row.personId ? { personId: row.personId } : {}),
    ...(row.relationshipId ? { employmentRelationshipId: row.relationshipId } : {}),
  };
}

/** The decisions of an agreement for a target over time. Audit actions `rules.applicability_decision.changed` and `.corrected`. */
export const decisionTimeline = defineTimeline({
  name: 'rules.applicability_decision',
  table: applicabilityDecision,
  subject: applicabilityDecisionKind,
  anchors: anchorsOf,
});

function valueOf(row: DecisionRow): DecisionFields {
  return {
    agreementId: row.agreementId,
    target: row.target,
    legalEntityId: row.legalEntityId,
    establishmentId: row.establishmentId,
    relationshipId: row.relationshipId,
    personId: row.personId,
    state: row.state,
    outcome: row.outcome,
    proposed: row.proposed,
    reasons: row.reasons,
    trigger: row.trigger,
    evidence: row.evidence,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    restatedFor: row.restatedFor,
  };
}

const actorOf = (ctx: OperationContext) => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);

// ---------------------------------------------------------------------------------------------
// Views

/** One decision as the screens show it. `evidence` is left out for a reader without the protected class. */
export interface DecisionView {
  readonly id: Id;
  readonly subjectId: Id;
  readonly agreementId: Id;
  readonly target: DecisionTarget;
  readonly legalEntityId: Id;
  readonly establishmentId: Id | null;
  readonly relationshipId: Id | null;
  readonly personId: Id | null;
  /** The person's name, for a relationship's own decision. */
  readonly personName: string | null;
  readonly state: 'proposed' | 'confirmed';
  readonly outcome: ApplicabilityOutcome;
  readonly proposed: 'applies' | 'does_not_apply' | 'uncertain';
  readonly reasons: readonly string[];
  readonly trigger: DecisionTrigger;
  readonly evidence?: string | null;
  readonly decidedAt: string | null;
  /** Half-open: `to` is the first day it no longer holds. */
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly restated: boolean;
}

function viewOf(row: Partial<DecisionRow> & Pick<DecisionRow, 'id'>, personName: string | null): DecisionView {
  return {
    id: row.id,
    subjectId: row.subjectId!,
    agreementId: row.agreementId!,
    target: row.target!,
    legalEntityId: row.legalEntityId!,
    establishmentId: row.establishmentId ?? null,
    relationshipId: row.relationshipId ?? null,
    personId: row.personId ?? null,
    personName,
    state: row.state!,
    outcome: row.outcome!,
    proposed: row.proposed!,
    reasons: row.reasons ?? [],
    trigger: row.trigger!,
    ...(row.evidence === undefined ? {} : { evidence: row.evidence }),
    decidedAt: row.decidedAt ?? null,
    from: row.validFrom!,
    to: row.validTo ?? null,
    restated: (row.restatedFor ?? null) !== null,
  };
}

/** The believed rows of some agreements' decisions, optionally of one target kind. */
async function currentRows(ctx: OperationContext, agreementIds: readonly Id[], target?: DecisionTarget): Promise<DecisionRow[]> {
  if (agreementIds.length === 0) return [];
  return ctx.tx.select().from(applicabilityDecision).where(and(
    eq(applicabilityDecision.organizationId, ctx.organization.id),
    inArray(applicabilityDecision.agreementId, [...agreementIds]),
    isNull(applicabilityDecision.supersededAt),
    target ? eq(applicabilityDecision.target, target) : undefined,
  ));
}

/** The relationship-level rows the viewer may read, with their protected evidence only when allowed. */
async function visibleRelationshipRows(ctx: OperationContext, agreementIds: readonly Id[]): Promise<DecisionView[]> {
  if (agreementIds.length === 0) return [];
  const rows = await readWithAccess<DecisionRow>(ctx, {
    capability: VIEW,
    subjectKind: applicabilityDecisionKind,
    subject: { person: applicabilityDecision.personId, relationship: applicabilityDecision.relationshipId, legalEntity: applicabilityDecision.legalEntityId },
    tables: applicabilityDecision,
    query: ({ where, select }) => ctx.tx.select({ ...selectAll, ...select }).from(applicabilityDecision).where(and(
      eq(applicabilityDecision.organizationId, ctx.organization.id),
      inArray(applicabilityDecision.agreementId, [...agreementIds]),
      eq(applicabilityDecision.target, 'relationship'),
      isNull(applicabilityDecision.supersededAt),
      where,
    )) as unknown as Promise<DecisionRow[]>,
  });
  const personIds = [...new Set(rows.map(row => row.personId).filter((value): value is Id => typeof value === 'string'))];
  const names = personIds.length === 0 ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  return rows.map(row => viewOf(row, row.personId ? names.get(row.personId) ?? null : null));
}

const selectAll = {
  id: applicabilityDecision.id,
  subjectId: applicabilityDecision.subjectId,
  validFrom: applicabilityDecision.validFrom,
  validTo: applicabilityDecision.validTo,
  agreementId: applicabilityDecision.agreementId,
  target: applicabilityDecision.target,
  legalEntityId: applicabilityDecision.legalEntityId,
  establishmentId: applicabilityDecision.establishmentId,
  relationshipId: applicabilityDecision.relationshipId,
  personId: applicabilityDecision.personId,
  state: applicabilityDecision.state,
  outcome: applicabilityDecision.outcome,
  proposed: applicabilityDecision.proposed,
  reasons: applicabilityDecision.reasons,
  trigger: applicabilityDecision.trigger,
  evidence: applicabilityDecision.evidence,
  decidedAt: applicabilityDecision.decidedAt,
  restatedFor: applicabilityDecision.restatedFor,
};

/** The view that holds on `on`, else the first one after it. */
function viewFor(views: readonly DecisionView[], on: LocalDate): DecisionView | null {
  const sorted = [...views].sort((a, b) => LocalDate.compare(a.from, b.from));
  return sorted.find(view => view.from <= on && (view.to === null || on < view.to)) ?? sorted.find(view => view.from > on) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Proposing

function rulesFor(country: string, on: LocalDate): AgreementRules {
  return portFor({ country }, agreementsPort, on);
}

interface Target {
  readonly kind: DecisionTarget;
  readonly id: Id;
  readonly legalEntityId: Id;
  /** For a relationship, its Establishment on the date, or `null` when unknown. */
  readonly establishmentId: Id | null;
  readonly personId: Id | null;
  /** The first day the target can be decided for (an Establishment's opening, a relationship's start). */
  readonly since: LocalDate;
}

/** What the pack proposes for one target on a date. */
async function proposalFor(ctx: OperationContext, agreement: AgreementRow, target: Target, date: LocalDate): Promise<ApplicabilityProposal> {
  const scope = (await scopeOf(ctx, [agreement.id])).map(line => ({ legalEntityId: line.legalEntityId, establishmentId: line.establishmentId, category: line.category }));
  const subject: ApplicabilityTarget = target.kind === 'establishment'
    ? { kind: 'establishment', legalEntityId: target.legalEntityId, establishmentId: target.id }
    : { kind: 'relationship', legalEntityId: target.legalEntityId, establishmentId: target.establishmentId ?? 'unknown' };
  const question = {
    agreement: { instrument: agreement.instrument, validFrom: agreement.validFrom, validTo: agreement.validTo },
    scope,
    target: subject,
    date,
  };
  const coverage = scopeCovering(question);
  if ('proposal' in coverage) return coverage.proposal;
  return rulesFor(agreement.country, date).propose({ ...question, covering: coverage.lines });
}

/**
 * Writes the pack's proposal for one target from a date, unless a decision already holds there
 * (a context change proposes again over a confirmed row, never over a waiting proposal). The
 * caller has checked access. Returns the written row, or `null` when nothing was written.
 */
async function writeProposal(ctx: CommandContext, agreement: AgreementRow, target: Target, from: LocalDate, trigger: DecisionTrigger): Promise<DecisionView | null> {
  const subjectId = decisionSubject(agreement.id, target.kind, target.id);
  const existing = await decisionTimeline.at(ctx, { subjectId, date: from });
  if (existing.state === 'known' && (trigger !== 'context_change' || existing.value.state === 'proposed')) return null;
  const proposal = await proposalFor(ctx, agreement, target, from);
  const entry = await decisionTimeline.change(ctx, {
    subjectId,
    from,
    value: {
      agreementId: agreement.id,
      target: target.kind,
      legalEntityId: target.legalEntityId,
      establishmentId: target.kind === 'establishment' ? target.id : target.establishmentId,
      relationshipId: target.kind === 'relationship' ? target.id : null,
      personId: target.personId,
      state: 'proposed',
      outcome: proposal.outcome,
      proposed: proposal.outcome,
      reasons: [...proposal.reasons],
      trigger,
      evidence: null,
      decidedBy: null,
      decidedAt: null,
      restatedFor: null,
    },
  });
  return viewOf({ ...entry.value, id: entry.id, subjectId, validFrom: entry.from, validTo: entry.to }, null);
}

async function relationshipTarget(ctx: OperationContext, relationshipId: Id, on: LocalDate | null): Promise<Target> {
  const facts = await people(ctx).employment(ctx, { relationshipId });
  if (!facts) throw new HuvelaError('not_found', { params: { subject: 'employment_relationship' }, message: 'rules: no relationship' });
  const date = on ?? facts.start;
  const context = await employmentContext(ctx, { relationshipId, date: LocalDate.max(date, facts.start) });
  return {
    kind: 'relationship',
    id: relationshipId,
    legalEntityId: facts.legalEntityId,
    establishmentId: context.establishment === 'unknown' ? null : context.establishment.id,
    personId: facts.personId,
    since: facts.start,
  };
}

/** Every Establishment an agreement's scope covers. */
async function scopedEstablishments(ctx: OperationContext, agreement: AgreementRow): Promise<Target[]> {
  const scope = await scopeOf(ctx, [agreement.id]);
  const targets = new Map<Id, Target>();
  for (const line of scope) {
    const establishments = await listEstablishments(ctx, { legalEntityId: line.legalEntityId, includeInactive: false });
    for (const item of establishments) {
      if (line.establishmentId !== null && line.establishmentId !== item.id) continue;
      targets.set(item.id, { kind: 'establishment', id: item.id, legalEntityId: item.legalEntityId, establishmentId: item.id, personId: null, since: item.openedOn });
    }
  }
  return [...targets.values()];
}

export interface ProposeInput {
  readonly agreementId: Id;
  /** Left out with `relationshipIds`: every Establishment the scope covers, and a renewal's predecessor's targets. */
  readonly establishmentIds?: readonly Id[];
  readonly relationshipIds?: readonly Id[];
  /** First day of applicability; by default the agreement's start, or the target's own start when later. */
  readonly from?: LocalDate | null;
}

export interface ProposeResult {
  readonly proposed: readonly DecisionView[];
  /** Targets that already have a decision on that date. */
  readonly skipped: number;
}

/**
 * Asks the Country Pack to propose whether an agreement applies, for the Establishments and
 * relationships named, or for every Establishment its scope covers (and, for a renewal, its
 * predecessor's targets). A target that already has a decision is left alone. Nothing feeds the
 * resolver until a person confirms.
 */
export const proposeApplicability = defineCommand('rules.proposeApplicability', async (ctx, input: ProposeInput): Promise<ProposeResult> => {
  const agreement = await findAgreement(ctx, input.agreementId);
  if (agreement.principalId !== null) throw refuseAgreement('domain_rule_violated', 'decide_on_principal', 'agreementId');
  const named = (input.establishmentIds?.length ?? 0) + (input.relationshipIds?.length ?? 0) > 0;
  const targets: { target: Target; trigger: DecisionTrigger }[] = [];
  const trigger: DecisionTrigger = agreement.predecessorId ? 'new_agreement' : 'proposal';
  if (named) {
    const covered = new Map((await scopedEstablishments(ctx, agreement)).map(item => [item.id, item]));
    for (const id of input.establishmentIds ?? []) {
      const found = covered.get(id);
      if (!found) throw refuseAgreement('domain_rule_violated', 'establishment_not_in_scope', 'establishmentIds');
      targets.push({ target: found, trigger });
    }
    for (const id of input.relationshipIds ?? []) targets.push({ target: await relationshipTarget(ctx, id, input.from ?? agreement.validFrom), trigger });
  }
  else {
    for (const target of await scopedEstablishments(ctx, agreement)) targets.push({ target, trigger });
    if (agreement.predecessorId) {
      const inherited = await currentRows(ctx, [agreement.predecessorId], 'relationship');
      for (const relationshipId of new Set(inherited.map(row => row.relationshipId).filter((value): value is Id => value !== null))) {
        try {
          targets.push({ target: await relationshipTarget(ctx, relationshipId, agreement.validFrom), trigger: 'new_agreement' });
        }
        catch (error) {
          if (!(error instanceof HuvelaError)) throw error;
        }
      }
    }
  }
  const proposed: DecisionView[] = [];
  let skipped = 0;
  for (const { target, trigger: why } of targets) {
    if (target.kind === 'relationship') {
      await authorize(ctx, { capability: MANAGE, subject: { personId: target.personId, relationshipId: target.id, legalEntityId: target.legalEntityId }, classes: ['employment'] });
    }
    const from = input.from ?? LocalDate.max(agreement.validFrom, target.since);
    const written = await writeProposal(ctx, agreement, target, from, why);
    if (written) proposed.push(written);
    else skipped += 1;
  }
  await recordAuditEvent(ctx, {
    action: 'rules.collective_agreement.applicability_proposed',
    subject: { kind: collectiveAgreementKind, id: agreement.id },
    reason: `${proposed.length} proposed, ${skipped} already decided`,
  });
  return { proposed, skipped };
});

// ---------------------------------------------------------------------------------------------
// Confirming

export interface ConfirmItem {
  /** The decision row the person saw: a newer one in its place is a version conflict. */
  readonly decisionId: Id;
  readonly outcome: ApplicabilityOutcome;
  /** What the person relied on; required when the outcome differs from the pack's proposal. */
  readonly evidence?: string | null;
}

/**
 * Reports a decision written over a row to the stream `rules.resolution`: for the Legal Entity when
 * it is an Establishment's decision, for the relationship when it is its own.
 */
async function reportDecision(ctx: CommandContext, row: DecisionRow, entry: { id: Id; from: LocalDate; to: LocalDate | null }): Promise<void> {
  const subjectId = row.target === 'relationship' && row.relationshipId !== null ? row.relationshipId : row.legalEntityId;
  await reportResolutionWrite(ctx, { subjectId, from: entry.from, to: entry.to, kind: 'applicability_decision', id: entry.id });
}

/** Records a person's decision over the row they saw, from the same date. The caller has checked access. */
async function writeConfirmation(ctx: CommandContext, row: DecisionRow, item: ConfirmItem, index: number): Promise<DecisionView> {
  if (!APPLICABILITY_OUTCOMES.includes(item.outcome)) throw refuseAgreement('invalid_input', 'outcome', `decisions.${index}.outcome`);
  const evidence = item.evidence?.trim() || null;
  if (evidence === null && item.outcome !== row.proposed) throw refuseAgreement('invalid_input', 'evidence_required', `decisions.${index}.evidence`);
  const entry = await decisionTimeline.change(ctx, {
    subjectId: row.subjectId,
    from: row.validFrom,
    value: { ...valueOf(row), state: 'confirmed', outcome: item.outcome, evidence, decidedBy: actorOf(ctx), decidedAt: ctx.clock.now(), restatedFor: null },
  });
  await reportDecision(ctx, row, entry);
  return viewOf({ ...entry.value, id: entry.id, subjectId: row.subjectId, validFrom: entry.from, validTo: entry.to }, null);
}

/**
 * Confirms decisions, one or many at once (an Establishment's proposals in bulk): applies, does not
 * apply, uncertain or conflict, with evidence. Each item names the row the person saw; if it was
 * replaced since, the whole confirmation is a version conflict.
 */
export const confirmApplicability = defineCommand('rules.confirmApplicability', async (ctx, input: { decisions: readonly ConfirmItem[] }): Promise<readonly DecisionView[]> => {
  if (input.decisions.length === 0) throw refuseAgreement('invalid_input', 'nothing_to_confirm', 'decisions');
  const rows = await ctx.tx.select().from(applicabilityDecision).where(and(
    eq(applicabilityDecision.organizationId, ctx.organization.id),
    inArray(applicabilityDecision.id, input.decisions.map(item => item.decisionId)),
  ));
  const confirmed: DecisionView[] = [];
  for (const [index, item] of input.decisions.entries()) {
    const row = rows.find(candidate => candidate.id === item.decisionId);
    if (!row) throw new HuvelaError('not_found', { params: { subject: 'applicability_decision' }, message: 'rules: no applicability decision' });
    if (row.supersededAt !== null) throw new HuvelaError('version_conflict', { message: 'rules: the applicability decision was replaced since it was read' });
    if (row.target === 'relationship') {
      await authorize(ctx, {
        capability: CONFIRM,
        subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
        classes: item.evidence?.trim() ? ['employment', 'protected'] : ['employment'],
      });
    }
    confirmed.push(await writeConfirmation(ctx, row, item, index));
  }
  return confirmed;
});

/**
 * Proposes for one relationship and, with an outcome, records a person's decision over it, below
 * the access check: for the module's own demo seed, which holds no Grant. The caller has checked
 * access (or is seeding).
 */
export async function decideForRelationship(ctx: CommandContext, input: { agreementId: Id; relationshipId: Id; from: LocalDate; outcome?: ApplicabilityOutcome; evidence?: string }): Promise<DecisionView | null> {
  const agreement = await findAgreement(ctx, input.agreementId);
  const target = await relationshipTarget(ctx, input.relationshipId, input.from);
  const proposed = await writeProposal(ctx, agreement, target, input.from, 'proposal');
  if (!proposed || !input.outcome) return proposed;
  const [row] = await ctx.tx.select().from(applicabilityDecision)
    .where(and(eq(applicabilityDecision.organizationId, ctx.organization.id), eq(applicabilityDecision.id, proposed.id)));
  return writeConfirmation(ctx, row!, { decisionId: proposed.id, outcome: input.outcome, evidence: input.evidence ?? null }, 0);
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface AgreementApplicability {
  readonly agreementId: Id;
  readonly title: string;
  readonly instrument: string;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly status: TermStatus;
  /** The Establishment's decision on `on` (or the next one), else `null`: not proposed yet. */
  readonly decision: DecisionView | null;
}

export interface EstablishmentApplicability {
  readonly id: Id;
  readonly name: string;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly agreements: readonly AgreementApplicability[];
  /** Relationships' own decisions at this Establishment the viewer may read. */
  readonly relationships: readonly DecisionView[];
}

export interface ApplicabilityOverview {
  readonly on: LocalDate;
  /** Decisions waiting for a person ("needs re-confirmation" included) the viewer can see. */
  readonly pending: number;
  readonly establishments: readonly EstablishmentApplicability[];
}

/**
 * Applicability by Establishment on `on` (today by default): for each Establishment, the agreements
 * in force or upcoming whose scope covers it, with its decision, and the relationships' own
 * decisions there. Filtered to one Legal Entity or one agreement when asked.
 */
export const applicabilityOverview = defineQuery('rules.applicability', async (ctx, input: { legalEntityId?: Id | null; agreementId?: Id | null; on?: LocalDate | null }): Promise<ApplicabilityOverview> => {
  const entities = new Map((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id, entity]));
  const principals = (await ctx.tx.select().from(collectiveAgreement).where(and(
    eq(collectiveAgreement.organizationId, ctx.organization.id),
    isNull(collectiveAgreement.principalId),
    input.agreementId ? eq(collectiveAgreement.id, input.agreementId) : undefined,
  )));
  const scope = await scopeOf(ctx, principals.map(row => row.id));
  const on = input.on ?? todayForAgreement(ctx, scope, entities);
  const shown = principals.filter(row => input.agreementId || termStatus(termOf(row), on) !== 'expired');
  const ids = shown.map(row => row.id);
  const establishmentRows = await currentRows(ctx, ids, 'establishment');
  const relationshipRows = await visibleRelationshipRows(ctx, ids);
  const establishments = (await listEstablishments(ctx, { includeInactive: false }))
    .filter(item => !input.legalEntityId || item.legalEntityId === input.legalEntityId);
  const result: EstablishmentApplicability[] = [];
  let pending = 0;
  for (const item of establishments) {
    const agreements: AgreementApplicability[] = [];
    for (const agreement of shown) {
      const covers = scope.some(line => line.agreementId === agreement.id && line.legalEntityId === item.legalEntityId && (line.establishmentId === null || line.establishmentId === item.id));
      if (!covers) continue;
      const subjectId = decisionSubject(agreement.id, 'establishment', item.id);
      const decision = viewFor(establishmentRows.filter(candidate => candidate.subjectId === subjectId).map(candidate => viewOf(candidate, null)), on);
      if (decision?.state === 'proposed') pending += 1;
      agreements.push({
        agreementId: agreement.id,
        title: agreement.title,
        instrument: agreement.instrument,
        validFrom: agreement.validFrom,
        validTo: agreement.validTo,
        status: termStatus(termOf(agreement), on),
        decision,
      });
    }
    const bySubject = new Map<Id, DecisionView[]>();
    for (const view of relationshipRows.filter(candidate => candidate.establishmentId === item.id)) {
      bySubject.set(view.subjectId, [...(bySubject.get(view.subjectId) ?? []), view]);
    }
    const relationships = [...bySubject.values()]
      .map(views => viewFor(views, on))
      .filter((view): view is DecisionView => view !== null);
    pending += relationships.filter(view => view.state === 'proposed').length;
    if (agreements.length === 0 && relationships.length === 0) continue;
    result.push({
      id: item.id,
      name: item.attributes?.name ?? item.registrationFormatted,
      legalEntityId: item.legalEntityId,
      legalEntityName: entities.get(item.legalEntityId)?.displayName ?? item.legalEntityName,
      agreements,
      relationships: relationships.sort((a, b) => (a.personName ?? '').localeCompare(b.personName ?? '')),
    });
  }
  return { on, pending, establishments: result };
});

/**
 * The decision readings that decide which agreements apply to a relationship on a date: what a
 * calculation pins in its Period Lock, so that a later confirmation, a correction or a retroactive
 * Clause Version records a Period Impact for it.
 */
export const applicabilityReadings = defineQuery('rules.applicabilityReadings', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<TimelineReading<unknown>[]> => {
  const context = await employmentContext(ctx, { relationshipId: input.relationshipId, date: input.date });
  const sets = await agreementsInForce(ctx, { legalEntityId: context.legalEntity.id, on: input.date });
  const subjectIds = sets.flatMap(({ principal }) => [
    decisionSubject(principal.id, 'relationship', input.relationshipId),
    ...(context.establishment === 'unknown' ? [] : [decisionSubject(principal.id, 'establishment', context.establishment.id)]),
  ]);
  const readings = await decisionTimeline.atMany(ctx, { subjectIds, date: input.date });
  return [...readings.values()];
});

// ---------------------------------------------------------------------------------------------
// The resolver's source

function decisionReading(reading: TimelineReading<DecisionRead> | undefined): DecisionReading | null {
  if (!reading || reading.state === 'unknown') return null;
  return { rowId: reading.id, target: reading.value.target, state: reading.value.state, outcome: reading.value.outcome, from: reading.from, to: reading.to };
}

/** A signed clause that calls for review of a dismissal in its effective interval. */
export const dismissalProtection = defineRuleParameter({
  key: 'rules.dismissal_protection', type: 'boolean', unit: 'none', labelKey: 'huvela.journeys.offboarding.assessment.sources.rules_protection_clauses',
});

export const collectiveDismissalProtection = defineQuery('rules.collectiveDismissalProtection', async (ctx, input: { relationshipId: Id; date: LocalDate }) => {
  const context = await employmentContext(ctx, input);
  const sets = await agreementsInForce(ctx, { legalEntityId: context.legalEntity.id, on: input.date });
  const establishment = context.establishment === 'unknown' ? null : context.establishment.id;
  let unknown = false;
  const clauses: Id[] = [];
  for (const { principal, addenda, scope } of sets) {
    const own = decisionSubject(principal.id, 'relationship', input.relationshipId);
    const site = establishment ? decisionSubject(principal.id, 'establishment', establishment) : null;
    const readings = await decisionTimeline.atMany(ctx, { subjectIds: site ? [own, site] : [own], date: input.date });
    const decision = decisionFor(decisionReading(readings.get(own)), decisionReading(site ? readings.get(site) : undefined));
    if (decision?.state === 'confirmed' && decision.outcome === 'does_not_apply') continue;
    if (decision?.state !== 'confirmed' || decision.outcome !== 'applies') {
      if (!decision && establishment && !scope.some(row => row.legalEntityId === context.legalEntity.id && (row.establishmentId === null || row.establishmentId === establishment))) continue;
      unknown = true;
      continue;
    }
    const candidates = agreementCandidates({ parameter: dismissalProtection, date: input.date, asKnownAt: null, decision,
      agreements: await agreementFacts(ctx, [principal, ...addenda]),
    });
    for (const candidate of candidates) {
      if (candidate.value === true && candidate.origin.versionId) clauses.push(Id.parse(candidate.origin.versionId));
      if (candidate.value === null) unknown = true;
    }
  }
  return { clauses, unknown };
});

/**
 * Clause versions of the agreements a person confirmed for the relationship (its own decision, else
 * its Establishment's), as known at the instant asked. Nothing for a Legal Entity's outcome.
 */
export const agreementSource: CandidateSource = {
  name: 'rules.collective_agreement',
  async gather(ctx, request, shared) {
    if (request.relationshipId === null || request.context === null) return { candidates: [], readings: [] };
    const relationshipId = request.relationshipId;
    const establishment = request.context.establishment === 'unknown' ? null : request.context.establishment.id;
    const find = () => agreementsInForce(ctx, { legalEntityId: request.legalEntityId, on: request.date });
    const sets = await (shared ? shared.once(['agreements-in-force', request.legalEntityId, request.date], find) : find());
    if (sets.length === 0) return { candidates: [], readings: [] };
    const subjectIds = sets.flatMap(({ principal }) => [
      decisionSubject(principal.id, 'relationship', relationshipId),
      ...(establishment ? [decisionSubject(principal.id, 'establishment', establishment)] : []),
    ]);
    const readings = shared
      ? new Map(await Promise.all([...new Set(subjectIds)].map(async id => [id, await shared.at(decisionTimeline, id, request.date, request.asKnownAt)] as const)))
      : await decisionTimeline.atMany(ctx, { subjectIds, date: request.date, ...(request.asKnownAt ? { asKnownAt: request.asKnownAt } : {}) });
    const candidates: OfferedCandidate[] = [];
    for (const { principal, addenda } of sets) {
      const own = decisionReading(readings.get(decisionSubject(principal.id, 'relationship', relationshipId)));
      const atEstablishment = establishment ? decisionReading(readings.get(decisionSubject(principal.id, 'establishment', establishment))) : null;
      const decision = decisionFor(own, atEstablishment);
      if (decision === null) continue;
      const group = [principal, ...addenda];
      const facts = () => agreementFacts(ctx, group);
      candidates.push(...agreementCandidates({
        parameter: request.parameter,
        date: request.date,
        asKnownAt: request.asKnownAt,
        decision,
        agreements: await (shared ? shared.once(['agreement-facts', ...group.map(row => row.id)], facts) : facts()),
      }));
    }
    return { candidates, readings: [...readings.values()] };
  },
};

// ---------------------------------------------------------------------------------------------
// Re-confirmation and retroactive clauses

/**
 * The employment context of a relationship changed from a date (a Movement applied, a relationship
 * confirmed): its own confirmed decisions whose Establishment no longer matches are proposed again
 * from that date, and every agreement in force whose scope covers its Establishment gets a proposal
 * there if it has none. Idempotent: a waiting proposal is left as it is.
 */
export async function reconsiderRelationship(ctx: CommandContext, input: { relationshipId: Id; effectiveDate: LocalDate }): Promise<number> {
  let target: Target;
  try {
    target = await relationshipTarget(ctx, input.relationshipId, input.effectiveDate);
  }
  catch (error) {
    if (error instanceof HuvelaError) return 0;
    throw error;
  }
  let written = 0;
  const sets = await agreementsInForce(ctx, { legalEntityId: target.legalEntityId, on: input.effectiveDate });
  for (const { principal } of sets) {
    const own = await decisionTimeline.at(ctx, { subjectId: decisionSubject(principal.id, 'relationship', target.id), date: input.effectiveDate });
    if (own.state === 'known' && own.value.state === 'confirmed' && own.value.establishmentId !== target.establishmentId) {
      if (await writeProposal(ctx, principal, target, input.effectiveDate, 'context_change')) written += 1;
    }
    if (target.establishmentId === null) continue;
    const covered = (await scopedEstablishments(ctx, principal)).find(item => item.id === target.establishmentId);
    if (covered && await writeProposal(ctx, principal, covered, LocalDate.max(input.effectiveDate, principal.validFrom), 'context_change')) written += 1;
  }
  if (written > 0) {
    await recordAuditEvent(ctx, {
      action: 'rules.applicability_decision.reconsidered',
      subject: { kind: applicabilityDecisionKind, id: target.id, legalEntityId: target.legalEntityId, employmentRelationshipId: target.id, ...(target.personId ? { personId: target.personId } : {}) },
      reason: `The employment context changed from ${input.effectiveDate}`,
    });
  }
  return written;
}

/**
 * The events the agreements part reacts to, as the people spec names them. The people area declares
 * and publishes them; these shapes are what this module reads (extra fields are ignored), so
 * delivery works by name whichever module declared them first.
 */
export const movementApplied = defineEventType('people.movement.applied.v1', z.object({
  relationshipId: Id.schema,
  effectiveDate: LocalDate.schema,
}));

export const relationshipConfirmed = defineEventType('people.relationship.confirmed.v1', z.object({
  relationshipId: Id.schema,
  startDate: LocalDate.schema,
}));

/** Restates the confirmed "applies" rows a retroactive Clause Version reaches, so Period Locks record impacts. Installed by `registerRules`. */
export const restateRetroactive: RetroactiveApproval = async (ctx, input) => {
  const rows = await currentRows(ctx, [input.agreementId]);
  const restatements = retroactiveRestatements(
    rows.map(row => ({ id: row.id, state: row.state, outcome: row.outcome, from: row.validFrom, to: row.validTo })),
    input.effect,
    input.approvedOn,
  );
  for (const restatement of restatements) {
    const row = rows.find(candidate => candidate.id === restatement.rowId)!;
    const entry = await decisionTimeline.correct(ctx, {
      subjectId: row.subjectId,
      from: restatement.from,
      to: restatement.to,
      value: { ...valueOf(row), restatedFor: input.versionId },
      reason: input.reason,
    });
    await reportDecision(ctx, row, entry);
  }
};
