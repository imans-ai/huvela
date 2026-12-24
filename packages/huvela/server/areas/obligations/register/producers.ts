/**
 * The producer registry (ADR 0053): an area declares, from composition, the facts that give rise to
 * obligations, never the obligations themselves. A producer names the outbox events it reacts to;
 * for each event it reports, from reads only, the facts the event is about as they stand now: a
 * fact that holds (an admission on its start date, a contract change on its effective date, a run
 * on its pay date), or a fact that no longer holds (a cancelled relationship or Movement). The
 * register matches a holding fact against the definitions of its Legal Entity on the fact date (the
 * pack's and the Organization's) and reconciles what it holds for that fact: it opens what is
 * missing, cancels what is no longer expected while still open, asks for a decision once delivered,
 * and moves the due date of an open one whose fact date moved. An annulled trigger therefore
 * cancels what it opened without the producer remembering to.
 *
 * `registerProducer` is called only from composition files, which also subscribe each trigger.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { EventData, EventType, OutboxEvent } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';
import type { SubjectEvent, PackDefinition } from '../definitions/ports';
import type { DatasetPin } from '../../../kernel/country';

/** A fact a producer reports as holding now. */
export interface SubjectOccurrence {
  readonly on: SubjectEvent;
  /**
   * The fact's own reference, stable while the fact is corrected: the relationship for an admission
   * or a termination, the Movement for a contract change, the run for a run. With `on` it names the
   * fact, and it is the stem of the key of every obligation the fact opens.
   */
  readonly reference: string;
  readonly factDate: LocalDate;
  readonly legalEntityId: Id;
  /** The record the obligations are about (a relationship, a run), of the producer's subject kind. */
  readonly subjectId: Id;
  /** For an obligation about a person: the relationship and the Person; `null` for a run. */
  readonly relationshipId: Id | null;
  readonly personId: Id | null;
  /** The relationship kind (`employee`, `intern`...), matched against a definition's `appliesTo`; `null` for a run. */
  readonly relationshipKind: string | null;
  /** A detail a definition may narrow on (`preliminary`); `null` for none. */
  readonly variant: string | null;
  /** References and codes for the copy (never a personal value). */
  readonly params?: Readonly<Record<string, string | number>>;
  /** An event-specific statutory definition with a deadline already pinned by its owning area. */
  readonly filing?: { readonly definition: PackDefinition; readonly dueOn: LocalDate; readonly versions: readonly DatasetPin[]; readonly organizationDays: readonly string[] };
}

/** What a producer reports about one fact: it holds as described, or it no longer holds. */
export type ProducerReport
  = | { readonly holds: true; readonly occurrence: SubjectOccurrence }
    | { readonly holds: false; readonly on: SubjectEvent; readonly reference: string };

/** An outbox event a producer reacts to: the subscriber's name and what the event says about which facts. */
export interface ProducerTrigger<D extends EventData = EventData> {
  readonly event: EventType<D>;
  /** The outbox subscriber's name (`obligations.<camelCase>`). */
  readonly name: string;
  /** Reads only: the facts the event is about, as they stand now. */
  react(ctx: OperationContext, event: OutboxEvent<D>): Promise<readonly ProducerReport[]>;
}

/** A trigger typed by its event, for a producer's list. */
export function defineTrigger<D extends EventData>(event: EventType<D>, name: string, react: (ctx: OperationContext, event: OutboxEvent<D>) => Promise<readonly ProducerReport[]>): ProducerTrigger {
  return {
    event: event as unknown as EventType<EventData>,
    name,
    react: react as (ctx: OperationContext, event: OutboxEvent<EventData>) => Promise<readonly ProducerReport[]>,
  };
}

export interface ProducerDefinition {
  /** `<module>.<snake_case>`: `people.relationships`. */
  readonly code: string;
  /** The module that owns the facts. */
  readonly area: string;
  /** The subject kind of the records the obligations it opens are about (`employment_relationship`). */
  readonly subjectKind: string;
  readonly triggers: readonly ProducerTrigger[];
}

const CODE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const producers = new Map<string, ProducerDefinition>();

/**
 * Registers a producer. Registering the same code again replaces it (the composition root may run
 * more than once). Returns the unregistration, for tests.
 */
export function registerProducer(definition: ProducerDefinition): () => void {
  if (!CODE.test(definition.code)) throw new TypeError(`A producer is named <module>.<snake_case>, not "${definition.code}"`);
  if (definition.triggers.length === 0) throw new TypeError(`Producer ${definition.code} reacts to no event`);
  const frozen = Object.freeze({ ...definition, triggers: Object.freeze([...definition.triggers]) });
  producers.set(frozen.code, frozen);
  return () => {
    if (producers.get(frozen.code) === frozen) producers.delete(frozen.code);
  };
}

/** The producer of a code. */
export const producerOf = (code: string): ProducerDefinition | undefined => producers.get(code);

/** Every registered producer, by code. */
export const registeredProducers = (): ProducerDefinition[] => [...producers.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
