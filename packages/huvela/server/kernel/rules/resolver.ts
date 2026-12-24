/**
 * The Rule Parameter resolver (ADR 0005): "what is the value of this parameter for this Employment
 * Relationship on this date, and where did it come from?".
 *
 * It reads the employment context to find the Legal Entity and so the Country Pack, reads the
 * pack's Statutory Dataset on the date, gathers candidates from every registered source (the
 * Company Policy and the collective and individual agreements), and lets the pack's pure precedence
 * function for that parameter choose. The answer always carries every candidate, the floor checks
 * and what to pin: the pack release, the dataset version and hash, the winning record's version,
 * the Timeline readings the sources read (`readings`, for a Period Lock's `uses`) and the Watched
 * Stream subjects whose later writes would change it (`watches`, for the lock's `watches`).
 */
import { dataset, packFor } from '../country';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import type { StreamWatch } from '../periods';
import { type EmploymentContext, employmentContext, employmentContextReader } from '../structure';
import type { Instant, LocalDate } from '../time';
import type { TimelineReading } from '../timeline';
import { type Decision, type OfferedCandidate, type ParameterRules, type RuleParameter, type StatutoryReading, decide } from './domain/decide';
import { type QualifierValues, parseQualifierValues } from './domain/qualifiers';
import type { RuleUnit } from './domain/values';
import { type CandidateRequest, candidateSources, implementationOn, ruleParameter } from './registry';
import { SourceReads } from './source-reads';
import { resolutionWatches } from './stream';

/** The answer for one parameter, with its provenance. */
export interface Resolution extends Decision {
  readonly parameter: RuleParameter;
  readonly unit: RuleUnit;
  readonly date: LocalDate;
  readonly asKnownAt: Instant | null;
  readonly legalEntityId: Id;
  /** `null` for a Legal Entity's outcome, which no relationship's agreement reaches. */
  readonly relationshipId: Id | null;
  /** The pack whose rules decided, with the release to pin. */
  readonly pack: { readonly code: string; readonly release: string };
  /** The qualifier values the rows were matched against (empty for a parameter without qualifiers). */
  readonly qualifiers: QualifierValues;
  /**
   * The Timeline readings the sources used (Company Policy versions, Applicability Decisions,
   * individual agreements), including those that yielded no candidate: pass them to a Period
   * Lock's `uses` so that a later change to any of them records a Period Impact.
   */
  readonly readings: readonly TimelineReading<unknown>[];
  /** The `rules.resolution` stream subjects to pass to the lock's `watches`, for writes no reading pins. */
  readonly watches: readonly StreamWatch[];
}

interface Holder {
  readonly id: Id;
  readonly country: string;
}

interface Scope {
  readonly parameter: RuleParameter;
  readonly date: LocalDate;
  readonly asKnownAt: Instant | null;
  readonly legalEntity: Holder;
  readonly relationshipId: Id | null;
  readonly context: EmploymentContext | null;
  readonly qualifiers: QualifierValues;
}

function readStatutory(holder: Holder, key: string | null, on: LocalDate): StatutoryReading {
  if (key === null) return { status: 'none' };
  const found = dataset(holder, key, on);
  if (found.status === 'found') return { status: 'found', content: found.content, pin: found.pin };
  if (found.status === 'stale_dataset') return { status: 'stale_dataset', key, release: found.release, coverageUntil: found.coverageUntil };
  return { status: 'unsupported', key, reason: found.reason };
}

/** The pack, its rules for the parameter on the date and the dataset reading they need. */
function packRules(scope: Pick<Scope, 'legalEntity' | 'parameter' | 'date'>): { pack: { code: string; release: string }; rules: ParameterRules | null; statutory: StatutoryReading } {
  const pack = packFor(scope.legalEntity);
  const implementation = implementationOn(pack, scope.parameter, scope.date);
  const statutory = readStatutory(scope.legalEntity, implementation?.rules.datasetKey ?? null, scope.date);
  return { pack: { code: pack.code, release: pack.release }, rules: implementation?.rules ?? null, statutory };
}

/**
 * A reading as a Resolution exposes it: what a Period Lock pins (the Timeline, the subject, the row
 * and its interval) without the row's value or reason, which may hold what the viewer of a
 * resolution may not read (an Applicability Decision's evidence).
 */
function pinnable(reading: TimelineReading<unknown>): TimelineReading<unknown> {
  if (reading.state === 'unknown') return reading;
  return { ...reading, value: null, reason: null };
}

async function resolveIn(ctx: OperationContext, scope: Scope, reads?: SourceReads): Promise<Resolution> {
  const { pack, rules, statutory } = packRules(scope);
  const request: CandidateRequest = {
    parameter: scope.parameter,
    date: scope.date,
    asKnownAt: scope.asKnownAt,
    legalEntityId: scope.legalEntity.id,
    relationshipId: scope.relationshipId,
    context: scope.context,
    qualifiers: scope.qualifiers,
  };
  const gathered: OfferedCandidate[] = [];
  const readings: TimelineReading<unknown>[] = [];
  for (const source of candidateSources()) {
    const offer = await source.gather(ctx, request, reads);
    gathered.push(...offer.candidates);
    readings.push(...offer.readings.map(pinnable));
  }
  const decision = decide({ parameter: scope.parameter, date: scope.date, qualifiers: scope.qualifiers, rules, statutory, gathered });
  return {
    ...decision,
    parameter: scope.parameter,
    unit: scope.parameter.unit,
    date: scope.date,
    asKnownAt: scope.asKnownAt,
    legalEntityId: scope.legalEntity.id,
    relationshipId: scope.relationshipId,
    pack,
    qualifiers: scope.qualifiers,
    readings,
    watches: resolutionWatches(scope.legalEntity.id, scope.relationshipId),
  };
}

/**
 * The value of a Rule Parameter for an Employment Relationship on a date, optionally as known at an
 * instant: `resolved` with the winner, or `needs_review`, `conflict`, `unsupported` or
 * `stale_dataset`, always with every candidate, the floor checks and the pins. A relationship that
 * does not exist is `not_found`; one not in force on the date is refused by the employment context.
 * An unregistered parameter is `invalid_input`; so are qualifiers outside the parameter's schema.
 *
 * For a qualified parameter, pass the relationship's `qualifiers` (its Job, its hours band): each
 * source's rows are matched against them; a source with no matching row is `needs_review`, one
 * with several is a `conflict`, and the winner carries the row it came from.
 */
interface ResolveInput {
  parameter: RuleParameter | string;
  relationshipId: Id;
  date: LocalDate;
  asKnownAt?: Instant | null;
  qualifiers?: Readonly<Record<string, string | number>> | null;
}

async function resolveRelationship(ctx: OperationContext, input: ResolveInput, contextOf: (input: { relationshipId: Id; date: LocalDate }) => Promise<EmploymentContext>, reads?: SourceReads): Promise<Resolution> {
  const parameter = ruleParameter(input.parameter);
  const qualifiers = parseQualifierValues(parameter.qualifiers, input.qualifiers);
  const context = await contextOf({ relationshipId: input.relationshipId, date: input.date });
  return resolveIn(ctx, {
    parameter,
    date: input.date,
    asKnownAt: input.asKnownAt ?? null,
    legalEntity: context.legalEntity,
    relationshipId: input.relationshipId,
    context,
    qualifiers,
  }, reads);
}

export const resolveRuleParameter = defineQuery('rules.resolve', (ctx, input: ResolveInput) =>
  resolveRelationship(ctx, input, request => employmentContext(ctx, request)));

/** Reuses input reads across parameters and days of one calculation. Discard before writing any inputs. */
export function ruleParameterReader(ctx: OperationContext): (input: ResolveInput) => Promise<Resolution> {
  const contextOf = employmentContextReader(ctx);
  const reads = new SourceReads(ctx);
  return input => resolveRelationship(ctx, input, request =>
    reads.once(['employment-context', request.relationshipId, request.date], () => contextOf(request)), reads);
}

/**
 * The outcome for a Legal Entity alone: the law and the Company Policy, with no relationship and so
 * no agreement. What the Company Policies page shows next to a policy.
 */
export function resolveForLegalEntity(ctx: OperationContext, input: { parameter: RuleParameter; legalEntity: Holder; date: LocalDate; asKnownAt?: Instant | null }): Promise<Resolution> {
  return resolveIn(ctx, {
    parameter: input.parameter,
    date: input.date,
    asKnownAt: input.asKnownAt ?? null,
    legalEntity: input.legalEntity,
    relationshipId: null,
    context: null,
    qualifiers: {},
  });
}

/**
 * One proposed candidate against the law alone, as the pack sees it on a date: how a new policy
 * version is validated. A row of a qualified value is checked with its own qualifiers.
 */
export function checkAgainstLaw(input: { parameter: RuleParameter; legalEntity: Holder; date: LocalDate; candidate: OfferedCandidate; qualifiers?: QualifierValues }): Decision {
  const { rules, statutory } = packRules(input);
  return decide({ parameter: input.parameter, date: input.date, qualifiers: input.qualifiers ?? {}, rules, statutory, gathered: [input.candidate] });
}
