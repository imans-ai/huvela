/**
 * Server entry point of the `outbox` kernel module: the transactional outbox (ADR 0010).
 *
 * A module publishes an event inside its command; subscribers in other modules receive it later,
 * at least once, with retries. A failing subscriber never breaks the publisher and never blocks
 * the other subscribers.
 *
 * - `defineEventType('<module>.<entity>.<past-tense>.v<n>', zodSchema)` in the publishing module,
 *   exported from its entry point. An unversioned name is refused.
 * - `publish(ctx, eventType, { subject, legalEntityId?, occurredAt?, data })` inside a command:
 *   delivered if, and only if, the command's transaction commits. `data` holds references, never
 *   personal values.
 * - `subscribe(eventType, { name: '<module>.<name>', handle(ctx, event) })` from the reacting
 *   module's composition file. `handle` runs in its own transaction and must be idempotent.
 * - `drainOutbox(ctx)` delivers what is due: run by the wake-up job this module enqueues after
 *   each commit that published, and by the scheduler's tick as a backstop.
 * - `failedDeliveries(ctx, {})`: deliveries given up after their last attempt.
 * - `purgeDeliveredEvents(ctx, {})`: deletes events delivered to every subscriber more than thirty
 *   days ago; the scheduler's hourly tick runs it.
 *
 * What it hides: delivery state per subscriber, retry with backoff, giving up after ten attempts
 * with the failure kept, ordering per subject, the wake-up job, idempotent redelivery. An event is
 * never a substitute for an authorization check or for a constraint that must hold atomically:
 * that work belongs in the publisher's command.
 */
export { defineEventType, subscribe } from './events';
export type { EventData, EventType, OutboxEvent, Subscriber } from './events';
export { drainOutbox, failedDeliveries, publish, purgeDeliveredEvents, registerOutboxJobs } from './store';
export type { DrainReport, FailedDelivery, PublishInput } from './store';
