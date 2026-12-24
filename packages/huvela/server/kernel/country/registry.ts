/**
 * The pack registry: which packs exist, which ports they implement over which periods, which
 * Statutory Datasets they ship. Filled once at boot by composition files; read by every lookup.
 */
import { HuvelaError } from '../errors';
import type { LocalDate } from '../time';
import { type Capability, capabilityOn, checkCoverages } from './domain/capability';
import {
  type CountryPack, type DatasetResult, GENERIC_PACK, type IdentifierCheck, type IdentifierKind, type IdentifierPort, type IdentifierUse, type Port,
  type PortImplementation, type StatutoryDataset, identifierPort, readDataset,
} from './ports';

const packs = new Map<string, CountryPack>();
const ports = new Map<string, Port<unknown>>();
/** Port name → pack code → implementations, ordered by period. */
const implementations = new Map<string, Map<string, PortImplementation[]>>();
/** Pack code → dataset key → dataset. */
const datasets = new Map<string, Map<string, StatutoryDataset>>();

type Undo = () => void;
const undoAll = (undos: Undo[]): Undo => () => {
  for (const undo of undos.reverse()) undo();
};

/**
 * Adds a pack. Registering the same pack again does nothing; another pack with a taken code, or a
 * second pack for a country already served, is refused. Returns the unregistration, for tests.
 */
export function registerCountryPack(pack: CountryPack): Undo {
  const taken = packs.get(pack.code);
  if (taken === pack) return () => {};
  if (taken) throw new Error(`Country Pack ${pack.code} is registered twice`);
  for (const other of packs.values()) {
    const shared = other.countries.find(country => pack.countries.includes(country));
    if (shared) throw new Error(`Country ${shared} is served by both ${other.code} and ${pack.code}`);
  }
  packs.set(pack.code, pack);
  return () => {
    if (packs.get(pack.code) === pack) packs.delete(pack.code);
  };
}

/** Declares a port, so the capability map shows it even where no pack implements it. */
export function registerPort(port: Port<unknown>): Undo {
  const taken = ports.get(port.name);
  if (taken === port) return () => {};
  if (taken) throw new Error(`Port ${port.name} is declared twice`);
  ports.set(port.name, port);
  return () => {
    if (ports.get(port.name) === port) ports.delete(port.name);
  };
}

/**
 * Registers packs' implementations of ports, from the composition file of the module that declares
 * the port. Registers the pack and the port as well. Refused when two periods of one pack and port
 * overlap. The capability map is derived from these registrations.
 */
export function registerPortImplementation(...entries: PortImplementation<unknown>[]): Undo {
  const undos: Undo[] = [];
  try {
    for (const entry of entries) {
      undos.push(registerCountryPack(entry.pack), registerPort(entry.port));
      const byPack = implementations.get(entry.port.name) ?? new Map<string, PortImplementation[]>();
      implementations.set(entry.port.name, byPack);
      const current = byPack.get(entry.pack.code) ?? [];
      if (current.includes(entry)) continue;
      const next = [...current, entry];
      checkCoverages(entry.port.name, entry.pack.code, next.map(item => item.coverage));
      byPack.set(entry.pack.code, next.sort((a, b) => (a.coverage.from ?? '').localeCompare(b.coverage.from ?? '')));
      undos.push(() => byPack.set(entry.pack.code, (byPack.get(entry.pack.code) ?? []).filter(item => item !== entry)));
    }
  }
  catch (error) {
    undoAll(undos)();
    throw error;
  }
  return undoAll(undos);
}

/** Registers packs' Statutory Datasets (and their packs). A key is shipped once per pack. */
export function registerDataset(...entries: StatutoryDataset[]): Undo {
  const undos: Undo[] = [];
  try {
    for (const entry of entries) {
      undos.push(registerCountryPack(entry.pack));
      const byKey = datasets.get(entry.pack.code) ?? new Map<string, StatutoryDataset>();
      datasets.set(entry.pack.code, byKey);
      const taken = byKey.get(entry.dataset.key);
      if (taken === entry) continue;
      if (taken) throw new Error(`Statutory Dataset ${entry.dataset.key} of pack ${entry.pack.code} is registered twice`);
      byKey.set(entry.dataset.key, entry);
      undos.push(() => {
        if (byKey.get(entry.dataset.key) === entry) byKey.delete(entry.dataset.key);
      });
    }
  }
  catch (error) {
    undoAll(undos)();
    throw error;
  }
  return undoAll(undos);
}

// ---------------------------------------------------------------------------------------------
// Lookups

/** Anything that carries a country, such as a Legal Entity, without this module knowing its type. */
export interface CountryHolder {
  /** ISO 3166-1 alpha-2. */
  readonly country: string;
}

const COUNTRY_CODE = /^[A-Z]{2}$/;

export function countryOf(holder: CountryHolder): string {
  const country = holder.country.trim().toUpperCase();
  if (!COUNTRY_CODE.test(country)) {
    throw new HuvelaError('invalid_input', { message: `"${holder.country}" is not an ISO 3166-1 alpha-2 country code`, details: { country: holder.country } });
  }
  return country;
}

function genericPack(): CountryPack {
  const found = packs.get(GENERIC_PACK);
  if (!found) throw new Error('The generic Country Pack is not registered (server/composition/country.ts)');
  return found;
}

/** The pack serving a country: its own, or `generic`. */
export function packFor(holder: CountryHolder): CountryPack {
  const country = countryOf(holder);
  for (const pack of packs.values()) {
    if (pack.countries.includes(country)) return pack;
  }
  return genericPack();
}

const implementationsOf = (pack: CountryPack, port: Port<unknown>) => implementations.get(port.name)?.get(pack.code) ?? [];

/** A port's capability in a pack on a date. */
export function packCapability(pack: CountryPack, port: Port<unknown>, on: LocalDate): Capability {
  return capabilityOn(implementationsOf(pack, port).map(entry => entry.coverage), on);
}

/** A port's capability for a country on a date: `unsupported` when nothing registered covers it. */
export function capability(holder: CountryHolder, port: Port<unknown>, on: LocalDate): Capability {
  return packCapability(packFor(holder), port, on);
}

/**
 * The implementation of a port for a country on a date. Throws `unsupported` (naming the port and
 * the pack) when the capability is unsupported, so a statutory calculation stops with a typed error.
 */
export function portFor<I>(holder: CountryHolder, port: Port<I>, on: LocalDate): I {
  const pack = packFor(holder);
  const found = implementationsOf(pack, port).find((entry) => {
    const { from, until } = entry.coverage;
    return (from === null || from <= on) && (until === null || on <= until);
  });
  if (!found) {
    throw new HuvelaError('unsupported', {
      i18nKey: 'huvela.country.errors.unsupported_port',
      params: { port: port.name, pack: pack.code, on },
      message: `Pack ${pack.code} does not implement ${port.name} on ${on}`,
    });
  }
  return found.implementation as I;
}

/** A Statutory Dataset of the country's pack on a fact date, with its pin, or why there is none. */
export function dataset<T = unknown>(holder: CountryHolder, key: string, on: LocalDate): DatasetResult<T> {
  const pack = packFor(holder);
  const found = datasets.get(pack.code)?.get(key);
  if (!found) return { status: 'unsupported', key, pack: pack.code, reason: 'no_dataset' };
  return readDataset(found, on) as DatasetResult<T>;
}

/** The identifier implementation in force for a pack: identifiers do not depend on a fact date. */
function identifiersOf(holder: CountryHolder): IdentifierPort {
  const pack = packFor(holder);
  const entries = implementationsOf(pack, identifierPort);
  const latest = entries[entries.length - 1];
  if (!latest) {
    throw new HuvelaError('unsupported', {
      i18nKey: 'huvela.country.errors.unsupported_port',
      params: { port: identifierPort.name, pack: pack.code },
      message: `Pack ${pack.code} does not implement ${identifierPort.name}`,
    });
  }
  return latest.implementation as IdentifierPort;
}

/** The identifier kinds of a country, optionally only those for one use. */
export function identifierKinds(holder: CountryHolder, use?: IdentifierUse): readonly IdentifierKind[] {
  const { kinds } = identifiersOf(holder);
  return use ? kinds.filter(kind => kind.uses.includes(use)) : kinds;
}

/** Validates a tax or registration identifier by kind, by the country's rules. */
export function validateIdentifier(holder: CountryHolder, kind: string, raw: string): IdentifierCheck {
  return identifiersOf(holder).validate(kind, raw);
}

// ---------------------------------------------------------------------------------------------
// What the Country packs page reads

/** Every registered pack: the named ones by code, `generic` last. */
export function registeredPacks(): readonly CountryPack[] {
  return [...packs.values()].sort((a, b) => Number(a.code === GENERIC_PACK) - Number(b.code === GENERIC_PACK) || a.code.localeCompare(b.code));
}

export function registeredPorts(): readonly Port<unknown>[] {
  return [...ports.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function datasetsOf(pack: CountryPack): readonly StatutoryDataset[] {
  return [...(datasets.get(pack.code)?.values() ?? [])].sort((a, b) => a.dataset.key.localeCompare(b.dataset.key));
}
