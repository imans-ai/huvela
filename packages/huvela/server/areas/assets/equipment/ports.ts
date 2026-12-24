/**
 * What the equipment group declares for other modules:
 *
 * - **Resource levels**: Kit lines name a Work Resource of the `work-access` group and a level; the
 *   additive merge keeps the higher level, which only that group can rank. It registers its ranking
 *   here (`registerResourceLevels`) from its composition file, so neither group imports the other's
 *   tables. Without a registration every level ranks the same and the first Kit's level is kept.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

/** Ranks the levels of a Work Resource: a higher number is a higher level. */
export type ResourceLevels = (ctx: OperationContext, workResourceIds: readonly Id[]) => Promise<(workResourceId: Id, level: string) => number>;

let levels: ResourceLevels | null = null;

/** Registers the ranking of Work Resource levels; called by the `work-access` group's composition file. */
export function registerResourceLevels(ranking: ResourceLevels): () => void {
  levels = ranking;
  return () => {
    if (levels === ranking) levels = null;
  };
}

/** The registered ranking, or one that ranks every level the same. */
export async function resourceLevels(ctx: OperationContext, workResourceIds: readonly Id[]): Promise<(workResourceId: Id, level: string) => number> {
  return levels ? levels(ctx, workResourceIds) : () => 0;
}
