/**
 * Server entry point of the `scheduler` kernel module: time-driven work without a recurring Host
 * schedule (ADR 0012). It is the only place in Huvela that deals with timed work: no other module
 * enqueues a delayed job (a CI check refuses one).
 *
 * - `defineWorkKind('<module>.<name>', payloadSchema)` in the owning module, exported from its
 *   entry point; `registerWorkHandler(kind, handle)` from that module's composition file. The
 *   handler re-reads state and does nothing if the work is done or no longer relevant; it is told
 *   when it runs late.
 * - `schedule(ctx, kind, { subject, key, due, payload })` inside a command: the work runs once when
 *   it falls due if, and only if, the command commits. `due` is an instant or a local date (and
 *   time) in the time zone of the Legal Entity or Establishment concerned. The same kind and key
 *   again moves it.
 * - `cancel(ctx, kind, { key })` inside a command.
 * - `runDue(ctx)` runs what has fallen due; the scheduler's own jobs call it.
 * - `failedDueWork(ctx, {})`: work given up after its last attempt, for the governance screens.
 * - `registerSchedulerJobs()` (composition root) and `tickOnRequest(event)` (Nitro plugin) wire the
 *   jobs and the self-healing tick.
 *
 * What it hides: the durable `due_work` rows that are the truth, wake-up jobs, the hourly
 * per-Organization tick with its idempotency key and jitter, restarting a broken chain on the next
 * request, draining the outbox as a backstop, purging finished rows after ninety days, retries
 * with an attempt count, and not replaying missed ticks after downtime. Nothing runs without a Host job runner: features with deadlines
 * must also show overdue state when read.
 */
export { defineWorkKind, registerWorkHandler } from './kinds';
export type { DueWork, WorkHandler, WorkKind, WorkPayload } from './kinds';
export { cancel, ensureTick, failedDueWork, registerHourlyWork, registerSchedulerJobs, runDue, schedule, tickOnRequest } from './store';
export type { FailedWork, RunReport, ScheduleInput, ScheduledWork } from './store';
export type { DueAt } from './domain/rules';
