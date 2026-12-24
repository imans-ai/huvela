/**
 * Relationship Predicates (ADR 0140): the closed criteria an Audience and every rule
 * record that decides a right or a duty are written over, so that a criterion means the same thing
 * everywhere. Pure.
 *
 * - The vocabulary is closed and holds only organisational facts of one Employment Relationship
 *   in force on a date. It offers no criterion of the `protected`, `health_*`, `compensation`,
 *   `disciplinary` or `performance` classes, no age, sex, nationality, union or representative
 *   fact and no custom field, and there is no override.
 * - Inside one list every predicate must hold for the same relationship; inside one predicate any
 *   of its values may. An empty list holds for every relationship in force.
 * - A fact the people area does not know on the date (before an imported relationship's cutover,
 *   ADR 0018) never matches. A relationship that is not in force on the date matches nothing.
 * - `relationshipMatches` is the in-memory evaluator; each people-port adapter writes the same
 *   rules as SQL (`relationshipWhere`), with the tenure thresholds of `tenureRange`.
 */
import { z } from 'zod';
import { HuvelaError } from '../../errors';
import { Id } from '../../ids';
import { LocalDate } from '../../time';

/** How a relationship's work is arranged (the work setting fact group). */
export const WORK_ARRANGEMENTS = ['on_site', 'hybrid', 'remote'] as const;
export type WorkArrangement = (typeof WORK_ARRANGEMENTS)[number];

/**
 * The Relationship Kinds (ADR 0014 item 3). The people area owns the list
 * (`relationships/core/domain/traits.ts`); it is repeated here because the kernel may not import an
 * area, and a test keeps the two equal.
 */
export const RELATIONSHIP_KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/**
 * A fact the people area holds no row for on the date asked, although the relationship is in force:
 * before an imported relationship's cutover date (ADR 0018), for example. Never a guess.
 */
export const UNKNOWN = 'unknown';
export type Unknown = typeof UNKNOWN;

/**
 * Tenure bands, counted from the recognised service start (`recognised_service_from`, else the
 * relationship's start): under 3 months, 3 to 12 months, 1 to 3 years, 3 to 5 years, 5 years or
 * more. Each band includes its lower bound: on the day a person completes 3 months they are in
 * `months_3_to_12`.
 */
export const TENURE_BANDS = ['under_3_months', 'months_3_to_12', 'years_1_to_3', 'years_3_to_5', 'over_5_years'] as const;
export type TenureBand = (typeof TENURE_BANDS)[number];

/** The closed list of predicate kinds. */
export const RELATIONSHIP_PREDICATE_KINDS = [
  'legal_entity', 'establishment', 'work_location', 'unit', 'job', 'relationship_kind', 'worker_category', 'work_arrangement', 'tenure', 'manages_people',
] as const;
export type RelationshipPredicateKind = (typeof RELATIONSHIP_PREDICATE_KINDS)[number];

/**
 * One criterion over one relationship in force on a date. `unit` matches the Organisational Unit
 * the relationship is assigned to, or, with `descendants`, also a unit below one of `values` on the
 * date; `worker_category` takes Worker Category codes of the serving Country Pack;
 * `manages_people` holds when the relationship holds a Unit Head appointment on the date or
 * someone reports to it then.
 */
export type RelationshipPredicate
  = | { readonly kind: 'legal_entity'; readonly values: readonly Id[] }
    | { readonly kind: 'establishment'; readonly values: readonly Id[] }
    | { readonly kind: 'work_location'; readonly values: readonly Id[] }
    | { readonly kind: 'unit'; readonly values: readonly Id[]; readonly descendants: boolean }
    | { readonly kind: 'job'; readonly values: readonly Id[] }
    | { readonly kind: 'relationship_kind'; readonly values: readonly RelationshipKind[] }
    | { readonly kind: 'worker_category'; readonly values: readonly string[] }
    | { readonly kind: 'work_arrangement'; readonly values: readonly WorkArrangement[] }
    | { readonly kind: 'tenure'; readonly values: readonly TenureBand[] }
    | { readonly kind: 'manages_people' };

/**
 * What the predicates read about one relationship in force on `on`, as a people-port adapter
 * answers it (`relationshipFacts`). Each fact the area holds no row for on that date is `unknown`.
 */
export interface RelationshipFacts {
  readonly relationshipId: Id;
  readonly personId: Id;
  /** The date the facts were read for. */
  readonly on: LocalDate;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  /** The last day (inclusive); `null` while open-ended. */
  readonly end: LocalDate | null;
  /** Where tenure counts from: the recognised service start, else `start`. */
  readonly serviceFrom: LocalDate;
  readonly establishmentId: Id | Unknown;
  /** `null` when the relationship has no Work Location. */
  readonly workLocationId: Id | null | Unknown;
  readonly arrangement: WorkArrangement | Unknown;
  readonly unitId: Id | Unknown;
  /**
   * The unit and every unit above it on the date, nearest first, through open units only; empty
   * when the unit is not open on the date. `unknown` exactly when `unitId` is.
   */
  readonly unitLine: readonly Id[] | Unknown;
  /** `null` when the relationship holds no Job (an external worker of the demo cast). */
  readonly jobId: Id | null | Unknown;
  readonly workerCategory: string | Unknown;
  readonly managesPeople: boolean;
}

const MAX_VALUES = 500;
const ids = z.array(Id.schema).min(1).max(MAX_VALUES);

/** The shape of one predicate, for route input and for definitions read back from storage. */
export const relationshipPredicateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('legal_entity'), values: ids }).strict(),
  z.object({ kind: z.literal('establishment'), values: ids }).strict(),
  z.object({ kind: z.literal('work_location'), values: ids }).strict(),
  z.object({ kind: z.literal('unit'), values: ids, descendants: z.boolean() }).strict(),
  z.object({ kind: z.literal('job'), values: ids }).strict(),
  z.object({ kind: z.literal('relationship_kind'), values: z.array(z.enum(RELATIONSHIP_KINDS)).min(1).max(RELATIONSHIP_KINDS.length) }).strict(),
  z.object({ kind: z.literal('worker_category'), values: z.array(z.string().trim().min(1).max(40)).min(1).max(MAX_VALUES) }).strict(),
  z.object({ kind: z.literal('work_arrangement'), values: z.array(z.enum(WORK_ARRANGEMENTS)).min(1).max(WORK_ARRANGEMENTS.length) }).strict(),
  z.object({ kind: z.literal('tenure'), values: z.array(z.enum(TENURE_BANDS)).min(1).max(TENURE_BANDS.length) }).strict(),
  z.object({ kind: z.literal('manages_people') }).strict(),
]);

/** A list of predicates that must all hold for the same relationship. */
export const relationshipPredicatesSchema = z.array(relationshipPredicateSchema).max(RELATIONSHIP_PREDICATE_KINDS.length * 4);

/** The months each band boundary lies at, in order. */
const BOUNDARIES: readonly number[] = [3, 12, 36, 60];

/**
 * The latest service start that has completed `months` months on `on`: a person whose service
 * started on or before it has. Month arithmetic clamps to the end of a month (30 November + 3
 * months is 28 February), so the boundary is found from the clamped sum, not by subtracting.
 */
function latestStartWith(months: number, on: LocalDate): LocalDate {
  let candidate = LocalDate.addMonths(on, -months);
  while (LocalDate.compare(LocalDate.addMonths(candidate, months), on) > 0) candidate = LocalDate.addDays(candidate, -1);
  for (;;) {
    const next = LocalDate.addDays(candidate, 1);
    if (LocalDate.compare(LocalDate.addMonths(next, months), on) > 0) return candidate;
    candidate = next;
  }
}

/**
 * The service starts that fall in a band on `on`: after `after` (exclusive, `null`: no lower
 * limit) and on or before `until` (`null`: no upper limit). What an adapter compares
 * `coalesce(recognised_service_from, start_date)` with in SQL.
 */
export function tenureRange(band: TenureBand, on: LocalDate): { readonly after: LocalDate | null; readonly until: LocalDate | null } {
  const index = TENURE_BANDS.indexOf(band);
  const lower = BOUNDARIES[index];
  const upper = index > 0 ? BOUNDARIES[index - 1] : undefined;
  return {
    after: lower === undefined ? null : latestStartWith(lower, on),
    until: upper === undefined ? null : latestStartWith(upper, on),
  };
}

/** The band a service start falls in on `on`. A start after `on` counts as under 3 months. */
export function tenureBand(serviceFrom: LocalDate, on: LocalDate): TenureBand {
  const band = TENURE_BANDS.find((candidate) => {
    const { after, until } = tenureRange(candidate, on);
    return (after === null || LocalDate.compare(serviceFrom, after) > 0) && (until === null || LocalDate.compare(serviceFrom, until) <= 0);
  });
  return band ?? 'under_3_months';
}

const among = <T>(value: T | null | Unknown, values: readonly T[]): boolean => value !== UNKNOWN && value !== null && values.includes(value);

/** Whether one predicate holds for the facts of a relationship in force on `on`. */
function holds(predicate: RelationshipPredicate, facts: RelationshipFacts, on: LocalDate): boolean {
  switch (predicate.kind) {
    case 'legal_entity':
      return predicate.values.includes(facts.legalEntityId);
    case 'establishment':
      return among(facts.establishmentId, predicate.values);
    case 'work_location':
      return among(facts.workLocationId, predicate.values);
    case 'unit':
      if (!predicate.descendants) return among(facts.unitId, predicate.values);
      return facts.unitLine !== UNKNOWN && facts.unitLine.some(unitId => predicate.values.includes(unitId));
    case 'job':
      return among(facts.jobId, predicate.values);
    case 'relationship_kind':
      return predicate.values.includes(facts.kind);
    case 'worker_category':
      return among(facts.workerCategory, predicate.values);
    case 'work_arrangement':
      return among(facts.arrangement, predicate.values);
    case 'tenure':
      return predicate.values.includes(tenureBand(facts.serviceFrom, on));
    case 'manages_people':
      return facts.managesPeople;
  }
}

/**
 * Whether every predicate holds for one relationship on `on` (the in-memory evaluator; an adapter's
 * `relationshipWhere` gives the same answer in SQL). `facts` must have been read for `on`; a
 * relationship not in force on `on` matches nothing.
 */
export function relationshipMatches(predicates: readonly RelationshipPredicate[], facts: RelationshipFacts, on: LocalDate): boolean {
  if (facts.on !== on) throw new TypeError(`The facts of relationship ${facts.relationshipId} were read for ${facts.on}, not ${on}`);
  const inForce = LocalDate.compare(facts.start, on) <= 0 && (facts.end === null || LocalDate.compare(on, facts.end) <= 0);
  return inForce && predicates.every(predicate => holds(predicate, facts, on));
}

/** Predicates from input or storage, validated; `invalid_input` names every refused path. */
export function parseRelationshipPredicates(value: unknown): readonly RelationshipPredicate[] {
  const parsed = relationshipPredicatesSchema.safeParse(value);
  if (!parsed.success) {
    throw new HuvelaError('invalid_input', {
      message: 'The relationship predicates are not of the closed vocabulary',
      details: { rule: 'relationship_predicates', issues: parsed.error.issues.map(issue => ({ path: issue.path.map(String), message: issue.message })) },
    });
  }
  return parsed.data as readonly RelationshipPredicate[];
}
