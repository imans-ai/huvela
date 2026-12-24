/**
 * The shared demo story: what a module's `demo.ts` imports to add its own facts to the fictional
 * group every screen shows in development. Never loaded in production.
 *
 * A module's seed is a plain object, typed with `DemoSeed`:
 *
 * ```ts
 * import type { DemoSeed } from '../../demo';
 *
 * export const demo: DemoSeed = {
 *   dependsOn: ['structure'],
 *   async seed(ctx, story) {
 *     for (const entity of story.legalEntities) {
 *       await createLegalEntity(ctx, { id: entity.id, name: entity.legalName, ... }); // through the entry point
 *     }
 *   },
 * };
 * ```
 *
 * - `dependsOn` names the modules whose seeds must run first (by their name in the composition
 *   root). The runner orders the seeds and reports a cycle.
 * - `seed(ctx, story)` runs inside the runner's one transaction; every command it calls joins it.
 *   It adds facts only through entry points, never by writing tables.
 * - `story` is the story bound to the Organization: every record has its deterministic `id`, every
 *   date is a calendar date relative to the anchor. Records of the module's own get ids from
 *   `story.id('<module>:<key>')` and dates from `story.date({ days: -10 })`.
 * - The story is never edited. A module that needs more declares it in its own seed, under keys
 *   prefixed with its own name; `story.cases` says who plays each named case.
 * - A record that happened before the load (a survey Round opened, answered, closed and released
 *   two quarters ago, so a trend screen has history) is written through the same commands under
 *   `at(ctx, when, (past) => …)` (`./past.ts`): `past` is the seed's context with a clock that
 *   reads `when`, so the record's audit events carry that instant. `when` is an Instant or a date
 *   (`story.date({ months: -6 })`, read as 09:00 in São Paulo); it must not be after the load's
 *   "now", and `at` works only inside the load. Each step of a past life cycle is its own `at`:
 *
 * ```ts
 * const round = await at(ctx, story.date({ months: -6 }), (past) => openRound(past, { ... }));
 * await at(ctx, story.date({ months: -5 }), (past) => closeRound(past, { id: round.id }));
 * ```
 *
 * A persona's own reads (the HR generalist opening their occupational health certificate) go
 * through the entry point a signed-in user calls, under `asPersona(ctx, { story, persona,
 * permissions }, (as) => …)` (`./as-persona.ts`): `as` acts as the persona's Host User with the Host
 * Permissions given, so the read is checked against their Grants and lands in the access log under
 * their name. Where the persona is not linked or not in force (a test that loads a few seeds) it
 * reads nothing and answers `null`.
 *
 * The runner (`./runner.ts`) and the people-port adapter backed by the cast
 * (`./cast-people-port.ts`) are reached only by the development middleware and by tests, never
 * through this file, so that a seed importing it creates no import cycle.
 */
import type { CommandContext } from '../kernel/http';
import type { DemoStory } from './domain/story';

export type {
  DateOffset, DemoAbsence, DemoActingAppointment, DemoCostCentre, DemoDottedLine, DemoEstablishment, DemoExternalParty, DemoJob,
  DemoLegalEntity, DemoMovement, DemoPerson, DemoPersona, DemoRelationship, DemoStory, DemoUnit, DemoWorkLocation, PersonaCode,
  RelationshipKind, StoryCases, StoryUnlinkedPersona, UnlinkedPersonaCode,
} from './domain/story';
export { PERSONAS, RELATIONSHIP_KINDS, UNLINKED_PERSONAS } from './domain/story';
export { type PersonaReader, asPersona } from './as-persona';
export { at } from './past';

/** A module's facts in the demo story: what its `demo.ts` exports instead of `null`. */
export interface DemoSeed {
  /** The modules whose seeds run before this one. */
  readonly dependsOn: readonly string[];
  /** Adds the module's facts through its entry point, inside the runner's transaction. */
  seed(ctx: CommandContext, story: DemoStory): Promise<void>;
}
