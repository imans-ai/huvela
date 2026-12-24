/**
 * Server entry point of the `people-port` kernel module: the facts about persons the kernel needs
 * (`ports.ts`), and how a kernel module reaches whichever adapter serves them.
 *
 * The module's only public surface (ADR 0010). It holds no data: Person and Employment Relationship
 * ids stored by kernel tables carry no foreign key, since the people tables are in a higher
 * migration range; a merge re-points them and a disposal leaves the id with a tombstone, so they
 * keep resolving.
 *
 * - A kernel module asks `people(ctx).managerOf(ctx, { relationshipId, on })`.
 * - The adapter is registered from the composition root (`registerPeoplePort`), or provided to
 *   one context (`providePeoplePort`, used by the test harness). With neither, asking is an
 *   `unsupported` error.
 * - Relationship Predicates: `relationshipWhere(ctx, { predicates, on, column })` is the
 *   condition in SQL, `relationshipFacts(ctx, { on, relationshipIds | personIds | predicates })`
 *   reads the facts and `relationshipMatches(predicates, facts, on)` decides in memory, with the
 *   same answers. The `audience` kernel and every rule record that decides a right or a duty are
 *   written over them. The adapter hides the joins to placement, Job, contract terms and
 *   management, tenure arithmetic and unit subtrees as of the date.
 * - A kernel module that stores Person ids registers how to re-point them on a merge
 *   (`registerMergeRepoint`, from its composition file); the people area runs every registered
 *   re-pointing (`mergeRepoints()`) inside the merge. A registration names the columns it moves
 *   (`moves`) and those it leaves on the absorbed Person on purpose (`keeps`: immutable evidence,
 *   Timelines), and a test of the people area fails for a Person-id column nobody names.
 */
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type OperationContext, type Provision, defineContribution } from '../http';
import { HuvelaError } from '../errors';
import type { LocalDate } from '../time';
import { type RelationshipFacts, type RelationshipPredicate, parseRelationshipPredicates } from './domain/predicates';
import type { MergeRepoint, PeoplePort, RelationshipFactsInput, RelationshipSubject } from './ports';

export { DISPLAY_NAME_PURPOSES, UNKNOWN, WORK_ARRANGEMENTS } from './ports';
export type {
  DisplayNamePurpose, EmploymentFacts, ManagerFacts, ManagerSource, MergeRepoint, PeoplePort, PersonMatch, RelationshipFactsInput, RelationshipSubject,
  Unknown, WorkArrangement, WorkSettingFacts,
} from './ports';
export {
  RELATIONSHIP_KINDS, RELATIONSHIP_PREDICATE_KINDS, TENURE_BANDS, parseRelationshipPredicates, relationshipMatches, relationshipPredicateSchema,
  relationshipPredicatesSchema, tenureBand, tenureRange,
} from './domain/predicates';
export type { RelationshipFacts, RelationshipKind, RelationshipPredicate, RelationshipPredicateKind, TenureBand } from './domain/predicates';

let registered: PeoplePort | null = null;

const peoplePortContribution = defineContribution<PeoplePort>('people-port', () => {
  if (!registered) throw new HuvelaError('unsupported', { message: 'No people port adapter is registered' });
  return registered;
});

/** Registers the adapter every context uses. Called once, from a composition file. */
export function registerPeoplePort(port: PeoplePort): void {
  registered = port;
}

/** Supplies an adapter to one context (`createContext({ provide: [providePeoplePort(fake)] })`). */
export function providePeoplePort(port: PeoplePort): Provision {
  return peoplePortContribution.provide(port);
}

/** The people port serving this context. */
export function people(ctx: OperationContext): PeoplePort {
  return peoplePortContribution.of(ctx);
}

/**
 * Relationship Predicates as a condition on `column` (relationship ids, or Person ids with `subject:
 * 'person'`) for a query's `where`: every predicate holds for the same relationship in force on
 * `on`. Predicates outside the closed vocabulary are refused with `invalid_input`.
 */
export async function relationshipWhere(
  ctx: OperationContext,
  input: { predicates: readonly RelationshipPredicate[]; on: LocalDate; column: AnyPgColumn; subject?: RelationshipSubject },
): Promise<SQL> {
  return people(ctx).relationshipWhere(ctx, { ...input, predicates: parseRelationshipPredicates(input.predicates) });
}

/**
 * The facts `relationshipMatches` reads, of the relationships in force on `on` among those asked:
 * by id, by Person, or every one for which some predicates hold (validated as `relationshipWhere`
 * validates them).
 */
export async function relationshipFacts(ctx: OperationContext, input: RelationshipFactsInput): Promise<readonly RelationshipFacts[]> {
  if ('predicates' in input) return people(ctx).relationshipFacts(ctx, { on: input.on, predicates: parseRelationshipPredicates(input.predicates) });
  return people(ctx).relationshipFacts(ctx, input);
}

const repoints = new Map<string, MergeRepoint>();

/**
 * Registers how a kernel module re-points the Person ids it stores when two Persons are merged.
 * Registering the same declaration again is harmless; a second, different one for a module is
 * refused. Returns the unregistration, for tests.
 */
export function registerMergeRepoint(repoint: MergeRepoint): () => void {
  const existing = repoints.get(repoint.module);
  if (existing && existing !== repoint) throw new TypeError(`The ${repoint.module} module already registered how to re-point Person ids on a merge`);
  repoints.set(repoint.module, repoint);
  return () => {
    if (repoints.get(repoint.module) === repoint) repoints.delete(repoint.module);
  };
}

/** Every registered merge re-pointing, in registration order (the composition root's boot order). */
export function mergeRepoints(): readonly MergeRepoint[] {
  return [...repoints.values()];
}

export { columnMergeRepoint } from './column-repoint';
