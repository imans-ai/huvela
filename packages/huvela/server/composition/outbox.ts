import { registerOutboxJobs } from '../kernel/outbox';

/**
 * Composition registration of the `outbox` kernel module: registers the wake-up job that drains
 * an Organization's outbox. Run once at boot by the composition root, in a fixed order.
 */
export function register(): void {
  registerOutboxJobs();
}
