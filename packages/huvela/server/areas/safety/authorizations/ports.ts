/**
 * Ports declared by operation group `authorizations` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { defineCatalogKind } from '../../../kernel/catalog';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { Clearance } from './domain/evaluation';

export const criticalActivityKind = defineCatalogKind({ key: 'safety.critical_activity', labelKey: 'huvela.safety.authorization.activity' });

/** Answered only for a worker already admitted through Safety's access check. */
export type MedicalClearance = (ctx: OperationContext, input: { relationshipId: Id; activity: string; activityId: Id; date: LocalDate; fitnessRequired: boolean }) => Promise<Clearance>;
let adapter: MedicalClearance = async () => 'unknown';

export const medicalClearance: MedicalClearance = (ctx, input) => adapter(ctx, input);

export function registerMedicalClearance(next: MedicalClearance): () => void {
  const previous = adapter;
  adapter = next;
  return () => {
    adapter = previous;
  };
}
