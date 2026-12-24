import { tickOnRequest } from '../kernel/scheduler';

/**
 * Restarts the scheduler's hourly tick (ADR 0012): after each response, the Organization behind
 * the request gets its tick for the current hour if this process has not ensured it yet. The
 * Host offers no recurring schedule and no Organization-wide context at boot, so the first request
 * of each Organization after a boot, and in every hour after it, is what heals a broken chain.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('afterResponse', event => tickOnRequest(event));
});
