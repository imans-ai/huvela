/**
 * Ports declared by operation group `management` of the `people` area (Country Pack ports,
 * registries other areas fill). Re-exported by the area's `ports.ts`, the file Country Packs
 * import.
 *
 * - Manager-missing reactions: what another group does when the due work `people.managerMissing`
 *   finds a relationship with nobody managing it on its date (the requirements group opens HR's
 *   Task). The reaction runs inside the due work's command and must be idempotent.
 * - Team summary sources: another area adds a count to the summary on "My team" (`/huvela/team`).
 *   See `TeamSummarySource`.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface ManagerMissingReaction {
  readonly id: string;
  react(ctx: CommandContext, input: { readonly relationshipId: Id; readonly on: LocalDate }): Promise<void>;
}

const reactions = new Map<string, ManagerMissingReaction>();

/** Registers a reaction, from the reacting group's composition; returns its unregistration, for tests. */
export function registerManagerMissingReaction(reaction: ManagerMissingReaction): () => void {
  const taken = reactions.get(reaction.id);
  if (taken && taken !== reaction) throw new TypeError(`Manager-missing reaction ${reaction.id} is registered twice`);
  reactions.set(reaction.id, reaction);
  return () => {
    if (reactions.get(reaction.id) === reaction) reactions.delete(reaction.id);
  };
}

export const managerMissingReactions = (): readonly ManagerMissingReaction[] => [...reactions.values()];

/** One line of the team summary: a count and where it leads. */
export interface TeamSummaryCount {
  /** Copy key in the source's own locale file, pluralised on `count` (`{count} requests waiting`). */
  readonly labelKey: string;
  readonly count: number;
  /** The source's own My team page the count opens (`/huvela/team/requests`). */
  readonly to: string;
}

/**
 * A source of the team summary on "My team". `count` gets the viewer's team as "My team" lists it
 * today (current reports, an Acting Manager's for the period, each one the viewer may read under
 * `huvela.team.use`) and counts only what the viewer may already open on the source's own My team
 * page. Counts and links only: never a reason, a content, a restricted item or its existence
 * (exclude restricted items before counting: a count of one discloses). `null` when the source has
 * nothing to say; a count of zero is not shown.
 */
export interface TeamSummarySource {
  /** `<module folder>.<snake_case>` (`services.team_requests`). */
  readonly key: string;
  /** A Host Permission the viewer must also hold for the source to be asked. */
  readonly permission?: PermissionCode;
  /** Position in the summary; gaps of ten. Sources without one follow, by key. */
  readonly order?: number;
  count(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate }): Promise<TeamSummaryCount | null>;
}

const SOURCE_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const summarySources = new Map<string, TeamSummarySource>();

/** Registers a team summary source, from the contributing module's composition file; returns its unregistration, for tests. */
export function registerTeamSummarySource(source: TeamSummarySource): () => void {
  if (!SOURCE_KEY.test(source.key)) throw new TypeError(`Team summary source key ${source.key} must be <module folder>.<snake_case>`);
  const taken = summarySources.get(source.key);
  if (taken && taken !== source) throw new TypeError(`Team summary source ${source.key} is registered twice`);
  summarySources.set(source.key, source);
  return () => {
    if (summarySources.get(source.key) === source) summarySources.delete(source.key);
  };
}

/** The registered sources, by `order`, then key. */
export const teamSummarySources = (): readonly TeamSummarySource[] => [...summarySources.values()]
  .sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || a.key.localeCompare(b.key));
