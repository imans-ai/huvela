/**
 * Ports declared by operation group `catalogue` of the `learning` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

type PinCompetencies = (ctx: OperationContext, competencyIds: readonly Id[]) => Promise<Id[]>;
let pin: PinCompetencies | undefined;

export function registerItemCompetencies(reader: PinCompetencies): void {
  pin = reader;
}

export async function pinItemCompetencies(ctx: OperationContext, ids: readonly Id[]): Promise<Id[]> {
  return pin && ids.length ? pin(ctx, ids) : [];
}
