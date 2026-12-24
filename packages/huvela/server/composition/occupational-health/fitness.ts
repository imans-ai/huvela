/**
 * Composition registration of operation group `fitness` of the `occupational-health` area: wires
 * its registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/occupational-health.ts`, in the group order.
 */
import { examResultsSheet } from '../../areas/occupational-health';
import { registerSheet } from '../../kernel/import';

export function register(): void {
  registerSheet(examResultsSheet);
}
