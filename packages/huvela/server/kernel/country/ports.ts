/**
 * What a Country Pack builds with (ADR 0005, ADR 0010): packs import this file, the pure kernel
 * modules and their own files, nothing else.
 *
 * - `defineCountryPack` names a pack, the countries it serves and its release.
 * - A module declares a port with `definePort` in its own `ports.ts`; a pack implements it with
 *   `implementPort`, saying from when and how well. The module's composition file registers the
 *   implementations (`registerPortImplementation` from the country entry point), and the
 *   capability map is derived from them.
 * - `defineStatutoryDataset` declares a dataset file; it is checked and its hash verified when it is
 *   defined, so a tampered file stops the release at boot instead of feeding a calculation.
 *   `readDataset` is how pack code reads one of its own datasets on a fact date.
 * - The identifier port (`identifierPort`) is the country module's own, the first port.
 */
import { LocalDate } from '../time';
import type { CapabilityLevel, Coverage } from './domain/capability';
import { type CheckedDataset, type DatasetSource, type DatasetVersionDefinition, checkDataset, selectVersion } from './domain/datasets';
import type { JsonValue } from './domain/hash';

export type { Capability, CapabilityLevel } from './domain/capability';
export { CAPABILITY_LEVELS } from './domain/capability';
export type { DatasetSource, DatasetVersionDefinition } from './domain/datasets';
export { contentHash } from './domain/datasets';
export type { JsonValue } from './domain/hash';

// ---------------------------------------------------------------------------------------------
// Packs

/** The code of the pack that serves every country without a pack of its own. */
export const GENERIC_PACK = 'generic';

export interface CountryPack {
  /** `br`, `generic`. */
  readonly code: string;
  /** ISO 3166-1 alpha-2 codes the pack serves; empty for `generic`, which serves the rest. */
  readonly countries: readonly string[];
  /** The release of the pack's rules and datasets, written into every pin. */
  readonly release: string;
  /** Copy key of the pack's name. */
  readonly labelKey: string;
}

const PACK_CODE = /^[a-z][a-z0-9-]*$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;
const PORT_NAME = /^[a-z][a-z0-9-]*\.[a-z][a-zA-Z0-9]*$/;

/** Declares a pack. `generic` serves no named country; every other pack serves at least one. */
export function defineCountryPack(pack: CountryPack): CountryPack {
  if (!PACK_CODE.test(pack.code)) throw new Error(`A Country Pack code is lowercase, such as br, not "${pack.code}"`);
  for (const country of pack.countries) {
    if (!COUNTRY_CODE.test(country)) throw new Error(`Country Pack ${pack.code}: "${country}" is not an ISO 3166-1 alpha-2 code`);
  }
  if ((pack.code === GENERIC_PACK) !== (pack.countries.length === 0)) {
    throw new Error(`Country Pack ${pack.code}: only the generic pack serves no named country`);
  }
  if (!pack.release) throw new Error(`Country Pack ${pack.code} has no release`);
  return Object.freeze({ ...pack, countries: Object.freeze([...pack.countries]) });
}

// ---------------------------------------------------------------------------------------------
// Ports

declare const implementationType: unique symbol;

/** A port a module declares: what core code asks a pack. `I` is the implementation's interface. */
export interface Port<I> {
  /** `<module>.<name>`, such as `calendar.holidays`. */
  readonly name: string;
  /** A statutory port computes what the law fixes; the `generic` pack never implements one. */
  readonly statutory: boolean;
  /** Copy key of the port's name on the Country packs page. */
  readonly labelKey: string;
  /** Carries `I` for the type checker; never set. */
  readonly [implementationType]?: I;
}

export function definePort<I>(port: { name: string; statutory: boolean; labelKey: string }): Port<I> {
  if (!PORT_NAME.test(port.name)) throw new Error(`A port name is <module>.<name>, such as calendar.holidays, not "${port.name}"`);
  return Object.freeze({ ...port }) as Port<I>;
}

/** A pack's implementation of a port over a period, as the module's composition registers it. */
export interface PortImplementation<I = unknown> {
  readonly pack: CountryPack;
  readonly port: Port<I>;
  readonly implementation: I;
  readonly coverage: Coverage;
}

export interface ImplementationOptions {
  /** First fact date covered (`YYYY-MM-DD`); open when left out. */
  readonly from?: string;
  /** Last fact date covered; open when left out. */
  readonly until?: string;
  /** `supported` unless the pack leaves something out. */
  readonly level?: Exclude<CapabilityLevel, 'unsupported'>;
  /** Copy keys saying what is left out or how it works. */
  readonly notes?: readonly string[];
}

/** A pack's implementation of a port. The `generic` pack cannot implement a statutory port. */
export function implementPort<I>(pack: CountryPack, port: Port<I>, implementation: I, options: ImplementationOptions = {}): PortImplementation<I> {
  if (pack.code === GENERIC_PACK && port.statutory) {
    throw new Error(`The generic pack implements no statutory port: ${port.name} answers unsupported for countries without a pack`);
  }
  const coverage: Coverage = {
    level: options.level ?? 'supported',
    from: options.from === undefined ? null : LocalDate.parse(options.from),
    until: options.until === undefined ? null : LocalDate.parse(options.until),
    notes: Object.freeze([...(options.notes ?? [])]),
  };
  return Object.freeze({ pack, port, implementation, coverage });
}

// ---------------------------------------------------------------------------------------------
// Statutory Datasets

/** A dataset file of a pack, checked and verified. */
export interface StatutoryDataset<T extends JsonValue = JsonValue> {
  readonly pack: CountryPack;
  readonly labelKey: string;
  readonly dataset: CheckedDataset<T>;
}

/**
 * Declares a dataset file of a pack: `key` is `<module>.<name>`, the same in every pack; each
 * version carries its dates, sources, hash and content. Append-only: a published version is never
 * edited, a correction is a new version (the later publication wins for the dates it covers).
 * Throws when the file is inconsistent or its content does not match its hash.
 */
export function defineStatutoryDataset<T extends JsonValue>(
  pack: CountryPack,
  definition: { key: string; labelKey: string; versions: readonly DatasetVersionDefinition<T>[] },
): StatutoryDataset<T> {
  return Object.freeze({ pack, labelKey: definition.labelKey, dataset: checkDataset({ key: definition.key, versions: definition.versions }) });
}

/** What a calculation stores to say which table it used. */
export interface DatasetPin {
  readonly pack: string;
  readonly release: string;
  readonly key: string;
  readonly version: string;
  readonly hash: string;
}

/**
 * A dataset on a fact date: its content with the pin, or why there is none. `stale_dataset` stops a
 * statutory calculation and names the coverage date and the release that has it; recording data
 * still works.
 */
export interface DatasetFound<T> {
  readonly status: 'found';
  readonly content: T;
  readonly pin: DatasetPin;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly sources: readonly DatasetSource[];
}

export interface DatasetStale {
  readonly status: 'stale_dataset';
  readonly key: string;
  readonly pack: string;
  /** The release whose coverage ended; a later one is needed. */
  readonly release: string;
  readonly coverageUntil: LocalDate;
}

export interface DatasetUnsupported {
  readonly status: 'unsupported';
  readonly key: string;
  readonly pack: string;
  readonly reason: 'no_dataset' | 'before_first_version' | 'not_in_force';
}

export type DatasetResult<T = unknown>
  = | DatasetFound<T>
    | DatasetStale
    | DatasetUnsupported;

/** A pack's own dataset on a fact date. */
export function readDataset<T extends JsonValue>(statutory: StatutoryDataset<T>, on: LocalDate): DatasetResult<T> {
  const { pack, dataset } = statutory;
  const selection = selectVersion(dataset, on);
  if (selection.status === 'stale_dataset') {
    return { status: 'stale_dataset', key: dataset.key, pack: pack.code, release: pack.release, coverageUntil: selection.coverageUntil };
  }
  if (selection.status === 'unsupported') return { status: 'unsupported', key: dataset.key, pack: pack.code, reason: selection.reason };
  const { version } = selection;
  return {
    status: 'found',
    content: version.content,
    pin: { pack: pack.code, release: pack.release, key: dataset.key, version: version.version, hash: version.hash },
    validFrom: version.validFrom,
    validTo: version.validTo,
    sources: version.sources,
  };
}

// ---------------------------------------------------------------------------------------------
// The identifier port

/** What an identifier identifies, so a form offers only the kinds that fit. */
export const IDENTIFIER_USES = ['legal_entity', 'establishment', 'person'] as const;
export type IdentifierUse = (typeof IDENTIFIER_USES)[number];

export interface IdentifierKind {
  /** The pack's code of the kind (`cnpj`, `tax_id`). */
  readonly code: string;
  readonly uses: readonly IdentifierUse[];
  /** Copy key of the kind's name. */
  readonly labelKey: string;
}

export interface IdentifierAccepted {
  readonly valid: true;
  readonly kind: string;
  /** What to store: separators removed, letters uppercased. */
  readonly value: string;
  /** What to show. */
  readonly formatted: string;
  /** Whether check digits were verified, or only the layout. */
  readonly checkDigits: boolean;
}

export interface IdentifierRefused {
  readonly valid: false;
  readonly kind: string;
  readonly reason: 'unknown_kind' | 'format' | 'check_digits';
}

export type IdentifierCheck
  = | IdentifierAccepted
    | IdentifierRefused;

/** Validating a tax or registration identifier by kind. */
export interface IdentifierPort {
  readonly kinds: readonly IdentifierKind[];
  validate(kind: string, raw: string): IdentifierCheck;
}

export const identifierPort = definePort<IdentifierPort>({
  name: 'country.identifiers',
  statutory: false,
  labelKey: 'huvela.country.ports.identifiers',
});
