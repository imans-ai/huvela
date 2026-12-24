/**
 * Composition registration of operation group `identity/lifecycle` of the `people` area: the
 * merge's subject kind and re-pointing of the area's own tables, the due work at the end of the
 * operational window, its People setting and the Access tab. Run at boot by
 * `server/composition/people.ts`, in the group order.
 */
import { registerLifecycle } from '../../../areas/people';

export function register(): void {
  registerLifecycle();
}
