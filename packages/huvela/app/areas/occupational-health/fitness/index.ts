/**
 * Operation group `fitness` of the `occupational-health` area, client side: its composables and
 * components, re-exported by the area's client entry (`app/areas/occupational-health/index.ts`).
 * Never imports `server/`.
 */
import { useHealthQueue } from '../queue';

export {};

export function useDeterminationQueue() {
  return useHealthQueue('determinations', ['to_conclude', 'restrictions']);
}
