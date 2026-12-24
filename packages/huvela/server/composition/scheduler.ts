import { registerSchedulerJobs } from '../kernel/scheduler';

/**
 * Composition registration of the `scheduler` kernel module: registers the hourly tick and the
 * wake-up job with the Host's job runner. Run once at boot by the composition root, in a fixed
 * order. Work Kind handlers are registered by their owning modules' own composition files.
 */
export function register(): void {
  registerSchedulerJobs();
}
