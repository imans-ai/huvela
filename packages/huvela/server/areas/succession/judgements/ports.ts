import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface TalentPlacement {
  readonly relationshipId: Id;
  readonly label: string;
  readonly placedOn: LocalDate;
  readonly stale: boolean;
}

type Source = (ctx: OperationContext, input: { relationshipIds: readonly Id[] }) => Promise<readonly TalentPlacement[]>;
let source: Source | undefined;

export function registerTalentPlacements(adapter: Source): () => void {
  const previous = source;
  source = adapter;
  return () => {
    if (source === adapter) source = previous;
  };
}

export async function placementSource(ctx: OperationContext, relationshipIds: readonly Id[]) {
  return (await source?.(ctx, { relationshipIds }) ?? []).filter(row => relationshipIds.includes(row.relationshipId));
}
