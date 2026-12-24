/**
 * Ports declared by operation group `moves` of the `journeys` area (pack ports, ports other modules
 * implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface KitLine {
  readonly action: 'keep' | 'return' | 'add' | 'carry_over';
  readonly label: string;
  readonly quantity: number;
}

type ReconcileKit = (ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; toRelationshipId?: Id }) => Promise<readonly KitLine[]>;
const reconcilers = new Map<string | undefined, ReconcileKit>();

export function registerKitReconciler(adapter: ReconcileKit, organizationId?: string): () => void {
  const existing = reconcilers.get(organizationId);
  if (existing && existing !== adapter) throw new Error('Journey kit reconciler already registered');
  reconcilers.set(organizationId, adapter);
  return () => {
    reconcilers.delete(organizationId);
  };
}

export async function proposeKit(ctx: OperationContext, input: Parameters<ReconcileKit>[1]): Promise<readonly KitLine[] | null> {
  const reconcile = reconcilers.get(ctx.organization.id) ?? reconcilers.get(undefined);
  return reconcile ? reconcile(ctx, input) : null;
}
