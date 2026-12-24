/**
 * Ports declared by operation group `filings` of the `obligations` area (ADR 0053). Re-exported by
 * the area's `ports.ts`, the file Country Packs import.
 *
 * - `obligations.filings`, a statutory port: the event types a pack knows (with their family and
 *   whether a builder exists), the layout version on a fact date, the Fact Notice builder per event
 *   type, the predecessors of an event, and the classification of an authority's rejection
 *   messages. A builder receives the facts the register gathered from Huvela's records (it imports
 *   no other module) and returns the notice with what is missing. No pack renders an official
 *   payload or transmits in the first release (`official_payload` is a later capability).
 */
import { definePort } from '../../../kernel/country';
import type { DatasetPin } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import type { FactNotice } from './domain/filing';

export type { FactNotice, NoticeField } from './domain/filing';

/** One event type a pack knows. */
export interface EventTypeInfo {
  /** `S-2200`. */
  readonly code: string;
  readonly family: string;
  readonly labelKey: string;
  /** A Fact Notice can be built; register entries without a builder are filled by hand. */
  readonly builder: boolean;
}

/**
 * The facts the register hands a builder: plain values read through the owning modules' entry
 * points on the fact date, keyed by where they come from. A value Huvela does not hold is absent.
 */
export interface FilingFacts {
  readonly eventType: string;
  readonly factDate: LocalDate;
  readonly relationshipKind: string | null;
  readonly registrationNumber: string | null;
  readonly legalEntity: { readonly name: string; readonly taxId: string | null; readonly country: string };
  /**
   * The worker's civil identity and identifiers by scheme (`cpf`), read through the people area
   * with the viewer's access; absent when the reader may not see them (the filer completes them).
   */
  readonly person: { readonly legalName: string | null; readonly birthDate: LocalDate | null; readonly identifiers: Readonly<Record<string, string>> } | null;
  /** Each people fact group read on the fact date, as its values (known groups only). */
  readonly groups: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** Base pay on the fact date, when the pay area holds it. */
  readonly basePay: { readonly amount: string | null; readonly currency: string | null; readonly payUnit: string } | null;
  /** The producer's parameters (the termination's reason code, the leave's category). */
  readonly params: Readonly<Record<string, string | number>>;
}

/** The layout a fact date falls under, or `stale` beyond the pack's coverage. */
export type LayoutResult
  = | { readonly status: 'found'; readonly layout: string; readonly pin: DatasetPin }
    | { readonly status: 'stale'; readonly coverageUntil: LocalDate };

/** What the filer of a rejection is told the messages mean. */
export type RejectionClass = 'data' | 'predecessor' | 'period_closed' | 'duplicate' | 'other';

export interface ObligationFilingsPort {
  readonly eventTypes: readonly EventTypeInfo[];
  /** The layout version in force for a fact date. */
  layout(date: LocalDate): LayoutResult;
  /** The Fact Notice of an event, from the facts; `null` when the pack has no builder for it. */
  build(facts: FilingFacts): FactNotice | null;
  /** The event types that must be on file (accepted) for the subject before this one. */
  predecessors(eventType: string): readonly string[];
  /** A first reading of an authority's messages, for the person who decides. */
  classifyRejection(messages: readonly { readonly code: string | null; readonly text: string }[]): RejectionClass;
}

export const obligationFilingsPort = definePort<ObligationFilingsPort>({
  name: 'obligations.filings',
  statutory: true,
  labelKey: 'huvela.obligations.ports.filings',
});
