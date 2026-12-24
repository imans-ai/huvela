/**
 * Ports declared by operation group `inputs` of the `payroll` area (ADR 0052). Re-exported by the
 * area's `ports.ts`.
 *
 * The Input Source registry. `payroll` declares the contract; composition files adapt each lower
 * area's reads into it (`server/composition/payroll/inputs.ts` registers the `pay` and `people`
 * sources; time, time off and benefits have their own files beside it). A
 * source is pulled, never pushes: it returns typed Input Facts with the Timeline readings it used
 * and a revision that changes whenever what it would return changes. No source names a Pay
 * Element: the per-Legal-Entity Input Mapping does.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { StreamWatch } from '../../../kernel/periods';
import type { Instant, LocalDate } from '../../../kernel/time';
import type { TimelineReading } from '../../../kernel/timeline';

/** What a source is asked about: one run's Legal Entity, schedule, period and kind. */
export interface RunScope {
  readonly runId: Id;
  readonly legalEntityId: Id;
  readonly payScheduleId: Id;
  readonly periodFrom: LocalDate;
  readonly periodTo: LocalDate;
  readonly runKind: string;
  /** An Individual Run's relationship. */
  readonly relationshipId: Id | null;
  readonly asKnownAt?: Instant;
}

export interface FactType {
  /** `<source>.<name>`: `pay.base_segment`, `time.overtime`. */
  readonly type: string;
  readonly labelKey: string;
  readonly unit: 'days' | 'hours' | 'units' | 'amount' | 'none';
  /** A context fact (a hire date, a category) travels to the processor but maps to no element. */
  readonly mapped: boolean;
  readonly exactDeductionMapping?: boolean;
}

/** One observation of a source. An amount appears only when Huvela valued it, with its derivation. */
export interface InputFactDraft {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly factType: string;
  readonly qualifier?: string | null;
  readonly quantity?: string | null;
  readonly unit?: string | null;
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly amount?: string | null;
  readonly currency?: string | null;
  /** The fact's own detail (a rate the line refers to, a date); never shown to a viewer without `payroll_financial`. */
  readonly detail?: Readonly<Record<string, unknown>>;
  readonly sourceRef?: string | null;
  readonly documentId?: Id | null;
}

export type Readiness
  = | { readonly state: 'ready' }
    | { readonly state: 'not_ready'; readonly reasonKey: string; readonly relationshipIds?: readonly Id[]; readonly link?: string | null }
    | { readonly state: 'not_applicable' };

export interface Collected {
  readonly facts: readonly InputFactDraft[];
  readonly readings: readonly TimelineReading<unknown>[];
  /** The streams of `streams` with the subjects the run read, for the lock's `watches`. */
  readonly watches: readonly StreamWatch[];
  /** Changes whenever what the source would return changes (ids and recording instants of what it read). */
  readonly revision: string;
}

export interface InputSource {
  /** `pay`, `people`, `time`, `time_off`, `benefits`, `compensation`. */
  readonly id: string;
  readonly labelKey: string;
  readonly factTypes: readonly FactType[];
  /** The Watched Streams of its non-Timeline data (ADR 0044); a Timeline write raises its impact by itself. */
  readonly streams: readonly string[];
  /** The relationships it puts on the run (the `pay` source: everyone whose base pay names the schedule in the period). */
  population?(ctx: OperationContext, scope: RunScope): Promise<readonly { readonly relationshipId: Id; readonly personId: Id }[]>;
  readiness(ctx: OperationContext, scope: RunScope): Promise<Readiness>;
  collect(ctx: OperationContext, scope: RunScope, relationships: readonly { readonly relationshipId: Id; readonly personId: Id }[]): Promise<Collected>;
  /** Pins source-owned evidence in the same transaction as the approved Input Set. */
  freeze?(ctx: CommandContext, scope: RunScope, inputSetId: Id, facts: readonly InputFactDraft[]): Promise<void>;
}

const sources = new Map<string, InputSource>();

/** Declares a source (a typed identity helper, so composition files get the contract checked). */
export const defineInputSource = (source: InputSource): InputSource => Object.freeze({ ...source });

/**
 * Registers a source, from a composition file. Registering an id again replaces it; a watch on a
 * stream the source did not declare is refused when it collects. Returns the unregistration.
 */
export function registerInputSource(source: InputSource): () => void {
  if (!/^[a-z][a-z0-9_]*$/.test(source.id) || source.id === 'entries') throw new TypeError(`An Input Source id is snake_case and not "entries", not "${source.id}"`);
  sources.set(source.id, source);
  return () => {
    if (sources.get(source.id) === source) sources.delete(source.id);
  };
}

/** The registered sources, by id. */
export const inputSources = (): readonly InputSource[] => [...sources.values()].sort((a, b) => a.id.localeCompare(b.id));

/** Every registered fact type, by type. */
export function factTypes(): ReadonlyMap<string, FactType & { readonly source: string }> {
  return new Map(inputSources().flatMap(source => source.factTypes.map(type => [type.type, { ...type, source: source.id }] as const)));
}

/** The default mapping by element code, used for a Legal Entity that has no mapping row for a fact type. */
export const DEFAULT_MAPPING: Readonly<Record<string, string>> = {
  'pay.base_segment': 'base_salary',
  'time_off.unpaid_absence': 'unpaid_absence',
  'time.overtime': 'overtime',
};
