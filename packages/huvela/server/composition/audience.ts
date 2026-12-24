/**
 * Composition registration of the `audience` kernel module: its subject kind, the derived rules of
 * `huvela.audiences.use` (none: names in a preview need a Grant) and how its listed Persons move on a
 * merge. Run once at boot by the composition root, in a fixed order.
 */
import { registerAudience } from '../kernel/audience';

export function register(): void {
  registerAudience();
}
