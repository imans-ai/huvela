/**
 * The group's two fact groups (ADR 0015 item 1), registered with the fact-group registry like any
 * other area's: `status` and `contract_terms`. Each validates a proposed value against what is in
 * force, writes it through its Timeline with the Movement as origin, reads it, and previews the
 * change for the Movement form.
 *
 * Writing the status also keeps the relationship's projected start and end dates in step, so
 * predicates such as `activeOn` read one row and never a Timeline.
 */
import { and, eq, ne } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type Instant, LocalDate } from '../../../../kernel/time';
import type { Timeline, TimelineReading } from '../../../../kernel/timeline';
import { contractPartyIssues } from '../external/contract-parties';
import type { StatusValue } from './domain/status';
import { refuse } from './errors';
import { categoryFor, contractTypesOf, relationshipPortFor } from './serving';
import { CONTRACT_TYPES, type ContractType, type FactGroup, type FactIssue, type FactReading } from './ports';
import { type ContractPackData, type TermExtension, peopleRelationship } from './schema';
import { contractTermsTimeline, statusTimeline } from './timelines';

export const STATUS_GROUP = 'status';
export const CONTRACT_TERMS_GROUP = 'contract_terms';

async function readMany<V>(ctx: OperationContext, timeline: Timeline<V, unknown>, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, FactReading<V>>> {
  if (input.relationshipIds.length === 0) return new Map();
  return timeline.atMany(ctx, { subjectIds: input.relationshipIds, date: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) }) as Promise<ReadonlyMap<Id, TimelineReading<V>>>;
}

// ---------------------------------------------------------------------------------------------
// status

export interface StatusFact {
  readonly status: StatusValue;
}

/**
 * The relationship status: `active` from a hire's (or a reinstatement's) effective date, `ended`
 * from the day after a termination's last day. A hire carries `active` whether or not the caller
 * sends it.
 */
export const statusGroup: FactGroup<StatusFact> = {
  id: STATUS_GROUP,
  dataClass: 'employment',
  labelKey: 'huvela.people.relationships_core.groups.status',
  timeline: statusTimeline.name,
  async validate(_ctx, { proposed, context }) {
    const expected: StatusValue = context.movementType === 'termination' ? 'ended' : 'active';
    const given = proposed && typeof proposed === 'object' ? (proposed as { status?: unknown }).status : undefined;
    const issues: FactIssue[] = given === undefined || given === expected ? [] : [{ field: ['status'], labelKey: 'huvela.people.relationships_core.errors.status_for_type' }];
    return { value: { status: expected }, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin, reason }) {
    const row = await statusTimeline.change(ctx, { subjectId: relationshipId, from: effectiveDate, value: { status: value.status }, origin, ...(reason ? { reason } : {}) });
    await refreshProjection(ctx, relationshipId);
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const row = await statusTimeline.correct(ctx, { subjectId: relationshipId, from, value: { status: value.status }, reason, origin: { movementId } });
    await refreshProjection(ctx, relationshipId);
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    // A relationship that a successor follows (a transfer between Legal Entities) keeps its end
    // until the successor is cancelled: a chain needs its predecessor ended.
    const [successor] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
      .where(and(
        eq(peopleRelationship.organizationId, ctx.organization.id),
        eq(peopleRelationship.predecessorRelationshipId, relationshipId),
        ne(peopleRelationship.recordState, 'cancelled'),
      ))
      .limit(1);
    if (successor) throw refuse('domain_rule_violated', 'cancel_the_successor_first');
    await statusTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
    // A cancelled end (a termination) leaves the relationship open-ended again.
    await refreshProjection(ctx, relationshipId);
  },
  read: (ctx, input) => readMany(ctx, statusTimeline, input),
  preview: (before, after) => [{ field: 'status', before: before?.status ?? null, after: after.status }],
};

/**
 * The projected dates, recomputed from the status rows believed now: the start is the first row's
 * first day; the end is the day before the last row when that row is `ended`. Recomputing (rather
 * than following the one row written) keeps the projection right after a termination, a
 * reinstatement that removes the end, and a cancelled future termination.
 */
export async function refreshProjection(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const { rows } = await statusTimeline.history(ctx, { subjectId: relationshipId });
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return;
  const endDate = last.value.status === 'ended' ? LocalDate.addDays(last.from, -1) : null;
  await ctx.tx.update(peopleRelationship).set({ startDate: first.from, endDate })
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)));
}

// ---------------------------------------------------------------------------------------------
// contract terms

/** The contract terms as a form or an import proposes them. Decimals may be numbers or text. */
export interface ContractTermsInput {
  /** A Worker Category of the serving pack for the kind; default: the kind's default category. */
  readonly category?: string | null;
  readonly contractType?: ContractType | null;
  readonly contractSubtype?: string | null;
  readonly plannedEnd?: LocalDate | null;
  readonly weeklyHours?: string | number | null;
  readonly fullTimeEquivalent?: string | number | null;
  readonly externalPartyId?: Id | null;
  /** An intern's supervisor at the school: a natural-person External Party. */
  readonly supervisorPartyId?: Id | null;
  /** The Contract Coordinator of a contractor or an external worker. */
  readonly coordinatorRelationshipId?: Id | null;
  readonly serviceDescription?: string | null;
}

/** The contract terms as stored and read. */
export interface ContractTermsFact {
  readonly workerCategory: string;
  readonly workerCategoryVersion: string | null;
  readonly contractType: ContractType;
  readonly contractSubtype: string | null;
  readonly plannedEnd: LocalDate | null;
  readonly extensions: readonly TermExtension[];
  readonly weeklyHours: string | null;
  readonly fullTimeEquivalent: string | null;
  readonly externalPartyId: Id | null;
  readonly supervisorPartyId: Id | null;
  readonly coordinatorRelationshipId: Id | null;
  readonly serviceDescription: string | null;
  readonly packData: ContractPackData;
}

const DECIMAL = /^\d{1,3}(?:\.\d{1,4})?$/;

/** An exact decimal as text, or an issue. */
function decimal(value: string | number | null | undefined, field: string, max: number, issues: FactIssue[]): string | null {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim().replace(',', '.');
  if (!DECIMAL.test(text) || Number(text) <= 0 || Number(text) > max) {
    issues.push({ field: [field], labelKey: `huvela.people.relationships_core.errors.${field === 'weeklyHours' ? 'weekly_hours' : 'full_time_equivalent'}` });
    return null;
  }
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

const text = (value: string | null | undefined, max: number): string | null => {
  const cleaned = (value ?? '').trim();
  return cleaned.length === 0 ? null : cleaned.slice(0, max);
};

/** The months and days a term covers, from its first day to its planned last day. */
function exceeds(start: LocalDate, plannedEnd: LocalDate, max: { months?: number; days?: number }): boolean {
  const months = max.months ? LocalDate.addMonths(start, max.months) : start;
  const limit = LocalDate.addDays(max.days ? LocalDate.addDays(months, max.days) : months, -1);
  return LocalDate.compare(plannedEnd, limit) > 0;
}

/**
 * The extensions of a fixed term: those already agreed, plus one when the same type and subtype
 * moves its planned end later (the pack counts them against the term's limit).
 */
function extended(before: ContractTermsFact | null, after: { contractType: string; subtype: string | null; plannedEnd: LocalDate | null; on: LocalDate }): readonly TermExtension[] {
  const agreed = before?.extensions ?? [];
  if (before === null || before.contractType !== 'fixed_term' || after.contractType !== 'fixed_term' || before.contractSubtype !== after.subtype) return agreed;
  if (before.plannedEnd === null || after.plannedEnd === null || LocalDate.compare(after.plannedEnd, before.plannedEnd) <= 0) return agreed;
  return [...agreed, { until: after.plannedEnd, agreedOn: after.on }];
}

/**
 * The contract terms: Worker Category (from the pack serving the Legal Entity, with its table
 * version), contract type and subtype from the pack's term rules, planned end, contracted hours and
 * full-time equivalent, External Party and service description; and, through the non-employee
 * guardrails, the External Party each kind must name, an intern's supervisor and the Contract
 * Coordinator that a contractor or an external worker has in place of a Reporting Line.
 */
export const contractTermsGroup: FactGroup<ContractTermsFact> = {
  id: CONTRACT_TERMS_GROUP,
  dataClass: 'employment',
  labelKey: 'huvela.people.relationships_core.groups.contract_terms',
  timeline: contractTermsTimeline.name,
  async validate(ctx, { before, proposed, context }) {
    const input = (proposed && typeof proposed === 'object' ? proposed : {}) as ContractTermsInput;
    const issues: FactIssue[] = [];
    const { port } = relationshipPortFor(context.country, context.effectiveDate);
    const category = categoryFor(port, context.kind, input.category ?? before?.workerCategory ?? null, context.effectiveDate);
    const contractType = input.contractType ?? 'indefinite';
    if (!(CONTRACT_TYPES as readonly string[]).includes(contractType)) issues.push({ field: ['contractType'], labelKey: 'huvela.people.relationships_core.errors.contract_type' });
    const subtype = text(input.contractSubtype, 40);
    const rule = contractTypesOf(port, context.kind).find(item => item.type === contractType && item.subtype === subtype);
    if (!rule) issues.push({ field: ['contractType'], labelKey: 'huvela.people.relationships_core.errors.contract_type' });
    const plannedEnd = input.plannedEnd ? LocalDate.parse(input.plannedEnd) : null;
    if (contractType === 'fixed_term' && plannedEnd === null) issues.push({ field: ['plannedEnd'], labelKey: 'huvela.people.relationships_core.errors.planned_end_required' });
    if (contractType === 'indefinite' && plannedEnd !== null) issues.push({ field: ['plannedEnd'], labelKey: 'huvela.people.relationships_core.errors.planned_end_indefinite' });
    if (plannedEnd !== null && LocalDate.compare(plannedEnd, context.effectiveDate) < 0) issues.push({ field: ['plannedEnd'], labelKey: 'huvela.people.relationships_core.errors.planned_end_before_start' });
    if (plannedEnd !== null && rule?.maxDuration && exceeds(context.effectiveDate, plannedEnd, rule.maxDuration)) {
      issues.push({ field: ['plannedEnd'], labelKey: 'huvela.people.relationships_core.errors.term_too_long' });
    }
    const value: ContractTermsFact = {
      workerCategory: category.code,
      workerCategoryVersion: category.tableVersion,
      contractType,
      contractSubtype: subtype,
      plannedEnd,
      extensions: extended(before, { contractType, subtype, plannedEnd, on: context.effectiveDate }),
      weeklyHours: decimal(input.weeklyHours, 'weeklyHours', 168, issues),
      fullTimeEquivalent: decimal(input.fullTimeEquivalent, 'fullTimeEquivalent', 1, issues),
      externalPartyId: input.externalPartyId ?? null,
      supervisorPartyId: input.supervisorPartyId ?? null,
      coordinatorRelationshipId: input.coordinatorRelationshipId ?? null,
      serviceDescription: text(input.serviceDescription, 2000),
      packData: before?.packData ?? {},
    };
    const present: Record<string, unknown> = { plannedEnd: value.plannedEnd, weeklyHours: value.weeklyHours, fullTimeEquivalent: value.fullTimeEquivalent, externalPartyId: value.externalPartyId, serviceDescription: value.serviceDescription };
    for (const field of category.requiredFields) {
      // The External Party is checked with the kind's guardrails below.
      if (field === 'externalPartyId') continue;
      if (present[field] === null || present[field] === undefined) issues.push({ field: [field], labelKey: 'huvela.people.relationships_core.errors.required_by_category' });
    }
    issues.push(...await contractPartyIssues(ctx, {
      relationshipId: context.relationshipId,
      personId: context.personId,
      legalEntityId: context.legalEntityId,
      kind: context.kind,
      effectiveDate: context.effectiveDate,
      requiredFields: category.requiredFields,
      proposed: { externalPartyId: value.externalPartyId, supervisorPartyId: value.supervisorPartyId, coordinatorRelationshipId: value.coordinatorRelationshipId },
      before: before ? { externalPartyId: before.externalPartyId ?? null, supervisorPartyId: before.supervisorPartyId ?? null, coordinatorRelationshipId: before.coordinatorRelationshipId ?? null } : null,
    }));
    return { value, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin }) {
    const row = await contractTermsTimeline.change(ctx, {
      subjectId: relationshipId,
      from: effectiveDate,
      value: { ...value, extensions: [...value.extensions] },
      origin,
    });
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const row = await contractTermsTimeline.correct(ctx, {
      subjectId: relationshipId,
      from,
      value: { ...value, extensions: [...value.extensions] },
      reason,
      origin: { movementId },
    });
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    await contractTermsTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
  },
  read: (ctx, input) => readMany(ctx, contractTermsTimeline as unknown as Timeline<ContractTermsFact, unknown>, input),
  preview: (before, after) => (['workerCategory', 'contractType', 'contractSubtype', 'plannedEnd', 'weeklyHours', 'fullTimeEquivalent', 'externalPartyId', 'supervisorPartyId', 'coordinatorRelationshipId'] as const)
    .filter(field => before === null || before[field] !== after[field])
    .map(field => ({ field, before: before?.[field] ?? null, after: after[field] })),
};
