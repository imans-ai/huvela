/**
 * Composition registration of the `action-plans` kernel module: its subject kinds, its reaction to
 * completed Tasks and its merge re-pointing. Run once at boot by the composition root. Areas
 * register their Origin Kinds (`registerOriginKind`) and action summary sources
 * (`registerActionSummarySource`) from their own composition files.
 */
import { registerActionPlans } from '../kernel/action-plans';

export function register(): void {
  registerActionPlans();
}
