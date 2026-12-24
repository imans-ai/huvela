/**
 * Server entry point of the `audience` kernel module: Audience definitions and their versions over
 * the closed criteria, evaluated on the `people-port` predicates, in SQL and in memory (ADR 0140).
 * An Audience addresses people; it never authorises, and rules that decide a right or a duty keep
 * their own records over the same predicates.
 *
 * The module's only public surface (ADR 0010).
 *
 * - Defining: `defineAudience(ctx, { definition, audienceId?, owner? }) → { audienceId, version,
 *   number, hash }`. A definition is `{ groups, persons, exclusions: { groups, persons } }`: an OR
 *   of groups of Relationship Predicates (inside a group every predicate holds for the same
 *   relationship in force on the date), plus listed Persons, minus exclusions, which win. Every call
 *   adds an immutable version; a consumer stores the version's id and an edit never retargets it.
 * - Named Audiences: `saveNamedAudience(ctx, { audienceId?, name?, definition? })`,
 *   `archiveNamedAudience`, `namedAudiences`.
 * - Evaluating a stored version on a date: `audienceWhere(ctx, { version, on, column })` is the
 *   condition on a column of Person ids; `audienceMatches(ctx, { version, on, personId |
 *   relationshipId })`; `snapshotAudience(ctx, { version, on })` the members' Person ids, what a
 *   consumer stores as who was invited or obliged; `explainAudience(ctx, { version, personId, on? })`
 *   names the groups and criteria that matched and what excluded the Person. The SQL and the
 *   in-memory answers agree.
 * - Authoring: `previewAudience(ctx, { version | definition, on?, by? })`, the total and one
 *   breakdown (Legal Entity, Establishment or unit) whose cells under five read "fewer than 5",
 *   with names only inside the author's Grant population for `huvela.audiences.use`;
 *   `describeAudience(ctx, { version })` for a summary; `searchAudiencePeople(ctx, { text })` finds
 *   Persons to list or exclude, inside the same cover only.
 *
 * Hidden: the OR-of-AND semantics on one relationship, effective dates, unknown facts (they never
 * match), exclusions, preview suppression and the predicates behind the people port. Refused with
 * no override: criteria outside the closed list and the forbidden ones (protected, health, pay,
 * performance or disciplinary data, age, sex, nationality, union or representative facts, custom
 * fields). Not here: a Visibility Restriction never removes anyone; nothing re-evaluates an
 * Audience to decide who owed something, and `people.inAudience` is not built.
 */
export {
  AUDIENCES_USE, PREVIEW_NAMES, archiveNamedAudience, audienceKind, audienceMatches, audienceWhere, defineAudience, describeAudience, explainAudience,
  namedAudiences, previewAudience, saveNamedAudience, searchAudiencePeople, snapshotAudience,
} from './audiences';
export type {
  AudienceDescription, AudienceExplanation, AudiencePersonView, AudiencePreview, AudienceVersionRef, NamedAudienceView, NamedAudiencesView,
} from './audiences';
export { FORBIDDEN_CRITERIA, MAX_CRITERIA, MAX_GROUPS, MAX_PERSONS, parseAudienceDefinition } from './definitions';
export type { AudienceDefinitionInput } from './definitions';
export type { AudienceDefinition, AudienceExclusions, AudienceGroup, ExclusionMatch, GroupMatch } from './domain/definition';
export { PREVIEW_DIMENSIONS, PREVIEW_MINIMUM } from './domain/preview';
export type { BreakdownCell, PreviewDimension } from './domain/preview';
export { registerAudience } from './registration';
export * as audienceInputs from './inputs';
