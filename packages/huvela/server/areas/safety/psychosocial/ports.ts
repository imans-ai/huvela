/**
 * Ports declared by operation group `psychosocial` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

export type EvidenceCheck = (ctx: OperationContext, ref: { id: Id; key: string }) => Promise<boolean>;
const evidenceChecks = new Map<'climate_theme' | 'goal_statistics', EvidenceCheck>();

export function registerEvidenceCheck(kind: 'climate_theme' | 'goal_statistics', check: EvidenceCheck): void {
  evidenceChecks.set(kind, check);
}

export function evidenceCheck(kind: 'climate_theme' | 'goal_statistics'): EvidenceCheck | undefined {
  return evidenceChecks.get(kind);
}
