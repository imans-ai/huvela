/**
 * The people port: the facts about persons the kernel needs, declared here so that kernel modules
 * can ask them before the people area exists.
 *
 * Three adapters implement it: the fake of the test harness (`test/support/people.ts`), a
 * development-only adapter backed by the demo story's cast, and later the people area, each
 * registered from the composition root. Every read takes the date it is asked about; a fact that
 * is not known yet is `null`, never a guess.
 */
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import type { RelationshipFacts, RelationshipPredicate, Unknown, WorkArrangement } from './domain/predicates';

export { UNKNOWN, WORK_ARRANGEMENTS } from './domain/predicates';
export type { Unknown, WorkArrangement } from './domain/predicates';

/** The facts of one Employment Relationship (pt: vínculo). `end` is `null` while it is open-ended. */
export interface EmploymentFacts {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

/** Where a relationship works on a date: its Establishment, its Work Location if any, and the arrangement. */
export interface WorkSettingFacts {
  readonly establishmentId: Id;
  readonly workLocationId: Id | null;
  readonly arrangement: WorkArrangement;
}

/** How a manager was found (ADR 0016): an explicit line, a Unit Head, a vacancy walked upward, an Acting Manager, or nobody. */
export type ManagerSource = 'explicit' | 'unit_head' | 'inherited' | 'acting' | 'none';

export interface ManagerFacts {
  /** The manager's relationship, or `null` when `source` is `none`. */
  readonly relationshipId: Id | null;
  readonly source: ManagerSource;
  /**
   * The substantive holder of the managing role: for `acting`, the manager the Acting Manager
   * stands in for (`null` when that headship is vacant); otherwise the same as `relationshipId`.
   */
  readonly substantiveRelationshipId: Id | null;
}

/** The purposes of a display name. Only `legal` may reveal a civil name hidden by a social name. */
export const DISPLAY_NAME_PURPOSES = ['everyday', 'formal', 'legal', 'sort', 'initials'] as const;
export type DisplayNamePurpose = (typeof DISPLAY_NAME_PURPOSES)[number];

/** One result of a picker search. */
export interface PersonMatch {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  /** The `everyday` display name. */
  readonly displayName: string;
}

/** What the column given to `relationshipWhere` holds. */
export type RelationshipSubject = 'relationship' | 'person';

/**
 * The relationships `relationshipFacts` reads: by id, every relationship of some Persons, or every
 * relationship of the Organization for which some predicates hold (an empty list: every one in
 * force), which is how the `audience` kernel lists the members of an Audience.
 */
export type RelationshipFactsInput
  = | { readonly on: LocalDate; readonly relationshipIds: readonly Id[] }
    | { readonly on: LocalDate; readonly personIds: readonly Id[] }
    | { readonly on: LocalDate; readonly predicates: readonly RelationshipPredicate[] };

export interface PeoplePort {
  /** The facts of a relationship, or `null` when it does not exist in this Organization. */
  employment(ctx: OperationContext, input: { relationshipId: Id }): Promise<EmploymentFacts | null>;
  /** The relationships of a Person in force on a date. */
  relationshipsOf(ctx: OperationContext, input: { personId: Id; on: LocalDate }): Promise<readonly EmploymentFacts[]>;
  /**
   * Every relationship of a Person, past, current and future, ordered by start: what the access
   * module tells a pre-hire from a former worker by (ADR 0081). A draft or a cancelled relationship
   * is not employment and is left out.
   */
  relationshipHistory(ctx: OperationContext, input: { personId: Id }): Promise<readonly EmploymentFacts[]>;
  /**
   * The work setting of a relationship on a date (what `structure.employmentContext` reads): `null`
   * when the relationship is not in force on that date, `unknown` when it is but no row covers the date.
   */
  workSetting(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<WorkSettingFacts | Unknown | null>;
  /**
   * The line manager of a relationship on a date, how it was found and the substantive holder;
   * `level` 2 is the manager's manager. Default level 1. A Contract Coordinator is never a manager.
   */
  managerOf(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate; level?: number }): Promise<ManagerFacts>;
  /** The relationships that report to a manager on a date, directly (`depth` 1) or down to `depth` levels. */
  reports(ctx: OperationContext, input: { managerRelationshipId: Id; on: LocalDate; depth: number }): Promise<readonly Id[]>;
  /**
   * Population predicate "reporting line": the relationships that report, down to `depth` levels
   * (every level when omitted), to any of `managerRelationshipIds` (the actor's own relationships)
   * on a date, as a condition on a column of relationship ids for a query's `where`. The access
   * module asks it as of today: authority follows the present.
   */
  reportingLineWhere(ctx: OperationContext, input: { managerRelationshipIds: readonly Id[]; on: LocalDate; depth?: number; column: AnyPgColumn }): Promise<SQL>;
  /**
   * Population predicate "in units": the relationships assigned on a date to any of `unitIds` or to
   * a unit below them, as a condition on a column of relationship ids.
   */
  inUnitsWhere(ctx: OperationContext, input: { unitIds: readonly Id[]; on: LocalDate; column: AnyPgColumn }): Promise<SQL>;
  /**
   * Relationship Predicates as a condition on a column for a query's `where`: with `subject`
   * `relationship` (the default) the column holds relationship ids and matches a relationship in
   * force on `on` for which every predicate holds; with `person` it holds Person ids and matches a
   * Person with at least one such relationship. Same answers as `relationshipMatches` over
   * `relationshipFacts`. Called through the module's `relationshipWhere`, which validates the predicates.
   */
  relationshipWhere(ctx: OperationContext, input: { predicates: readonly RelationshipPredicate[]; on: LocalDate; column: AnyPgColumn; subject?: RelationshipSubject }): Promise<SQL>;
  /**
   * What the predicates read about relationships in force on `on`: those among `relationshipIds`,
   * every relationship of `personIds`, or every relationship for which `predicates` hold (as
   * `relationshipWhere` decides them). A relationship not in force on the date, a draft and an
   * unknown id are left out.
   */
  relationshipFacts(ctx: OperationContext, input: RelationshipFactsInput): Promise<readonly RelationshipFacts[]>;
  /** The organisational units a relationship belongs to on a date. */
  unitsOf(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<readonly Id[]>;
  /** The Unit Head of a unit on a date, as a relationship id, or `null` when the headship is vacant. */
  unitHead(ctx: OperationContext, input: { unitId: Id; on: LocalDate }): Promise<Id | null>;
  /** Display names of Persons for one purpose, keyed by Person id; unknown ids are left out. */
  displayNames(ctx: OperationContext, input: { personIds: readonly Id[]; purpose: DisplayNamePurpose }): Promise<ReadonlyMap<Id, string>>;
  /** Persons whose names match `text`, for pickers, at most `limit` (default 20). */
  search(ctx: OperationContext, input: { text: string; on: LocalDate; limit?: number }): Promise<readonly PersonMatch[]>;
}

/**
 * How a kernel module that stores Person ids moves them from an absorbed Person to the survivor
 * when the people area merges two Persons. It runs inside the merge's transaction and must leave no
 * reference to `from`.
 */
export interface MergeRepoint {
  /** The registering kernel module (`tasks`, `approvals`...). */
  readonly module: string;
  /** The Person-id columns `repoint` moves to the survivor (read by the people area's coverage test). */
  readonly moves?: readonly AnyPgColumn[];
  /**
   * The Person-id columns it leaves on the absorbed Person on purpose: immutable evidence and
   * Timeline rows, which a merge never rewrites. They resolve through the absorbed Person's
   * tombstone (`merged_into_id`).
   */
  readonly keeps?: readonly AnyPgColumn[];
  repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void>;
}
