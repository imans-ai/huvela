/**
 * Event types and subscribers: what may be published, and who reacts to it.
 *
 * The publishing module declares each event type once with `defineEventType` and exports it from
 * its entry point; a reacting module subscribes to it from its own composition file. Both live in
 * memory: the registry is filled at boot, before any request.
 */
import type { z } from 'zod';
import type { Id, SubjectRef } from '../ids';
import type { CommandContext } from '../http';
import type { Instant } from '../time';
import { assertEventTypeName, assertSubscriberName } from './domain/rules';

/** The data of an event: references (ids, codes, dates), never personal values. */
export type EventData = Record<string, unknown>;

/** A declared event type: its versioned name and the schema of its data. */
export interface EventType<D extends EventData> {
  /** `<module>.<entity>.<past-tense>.v<n>`. */
  readonly type: string;
  readonly data: z.ZodType<D>;
}

/** The versioned event envelope, as a subscriber receives it. */
export interface OutboxEvent<D extends EventData = EventData> {
  readonly id: Id;
  readonly type: string;
  readonly organizationId: string;
  readonly legalEntityId: Id | null;
  readonly occurredAt: Instant;
  readonly subject: SubjectRef;
  readonly data: D;
}

/**
 * A reaction to an event type. `handle` runs in a transaction of its own, with the delivery's
 * bookkeeping: what it writes commits only if it returns. It may run more than once for the same
 * event (after a crash or a lost acknowledgement), so it must be idempotent; `event.id` is stable
 * across deliveries.
 */
export interface Subscriber<D extends EventData> {
  /** `<module>.<name>`, the reacting module first; unique per event type. */
  readonly name: string;
  handle(ctx: CommandContext, event: OutboxEvent<D>): Promise<void>;
}

const declared = new WeakSet<object>();
const subscribers = new Map<string, Map<string, { eventType: EventType<EventData>; subscriber: Subscriber<EventData> }>>();

/**
 * Declares an event type. The name is `<module>.<entity>.<past-tense>.v<n>` and is refused
 * without its version; `data` is the zod schema of the event's data, checked when it is published
 * and again when it is delivered. A new shape of data is a new version, published beside the old
 * one until every subscriber has moved.
 *
 * ```ts
 * export const employmentStarted = defineEventType('people.employment.started.v1', z.object({ relationshipId: Id.schema }));
 * ```
 */
export function defineEventType<D extends EventData>(type: string, data: z.ZodType<D>): EventType<D> {
  assertEventTypeName(type);
  const eventType = Object.freeze({ type, data });
  declared.add(eventType);
  return eventType;
}

/** Refuses anything that did not come from `defineEventType`. */
export function assertDeclared(eventType: EventType<EventData>): void {
  if (!declared.has(eventType)) throw new TypeError(`Event type ${String(eventType?.type)} was not declared with defineEventType`);
  assertEventTypeName(eventType.type);
}

/**
 * Subscribes a reaction to an event type; called from the reacting module's composition file.
 * Every event of that type published afterwards is delivered to it at least once, in publication
 * order per subject. Subscribing the same name again replaces the reaction (the composition root
 * may run more than once). Returns the unsubscription, for tests.
 */
export function subscribe<D extends EventData>(eventType: EventType<D>, subscriber: Subscriber<D>): () => void {
  assertDeclared(eventType as unknown as EventType<EventData>);
  assertSubscriberName(subscriber.name);
  const entry = { eventType: eventType as unknown as EventType<EventData>, subscriber: subscriber as unknown as Subscriber<EventData> };
  const forType = subscribers.get(eventType.type) ?? new Map();
  forType.set(subscriber.name, entry);
  subscribers.set(eventType.type, forType);
  return () => {
    if (subscribers.get(eventType.type)?.get(subscriber.name) === entry) subscribers.get(eventType.type)!.delete(subscriber.name);
  };
}

/** The names of the subscribers of an event type now, in subscription order. */
export function subscriberNames(type: string): string[] {
  return [...(subscribers.get(type)?.keys() ?? [])];
}

/** The reaction registered under `name` for `type`, if it is still subscribed. */
export function findSubscriber(type: string, name: string): { eventType: EventType<EventData>; subscriber: Subscriber<EventData> } | undefined {
  return subscribers.get(type)?.get(name);
}
