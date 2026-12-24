/**
 * Operation group `adaptation` of the `occupational-health` area, client side: its composables and
 * components, re-exported by the area's client entry (`app/areas/occupational-health/index.ts`).
 * Never imports `server/`.
 */
import { useHealthQueue } from '../queue';

export { default as TeamSafety } from './TeamSafety.vue';
export { default as AdaptationQueue } from './AdaptationQueue.vue';
export { default as AccommodationEditor } from './AccommodationEditor.vue';

export function useAdaptationQueue() {
  return useHealthQueue('adaptation', ['plans', 'requests', 'follow_up']);
}
