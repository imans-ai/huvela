/**
 * The two queries screens read: the Country packs page (every pack, its capability map and its
 * datasets) and the capability flags of one country (banners and the "records only" notice).
 */
import { type OperationContext, type Provision, defineContribution, defineQuery } from '../http';
import { type LocalDate, TimeZone, today } from '../time';
import type { Capability } from './domain/capability';
import { type CountryPack, GENERIC_PACK } from './ports';
import { selectVersion } from './domain/datasets';
import { countryOf, datasetsOf, packCapability, packFor, registeredPacks, registeredPorts } from './registry';

// ---------------------------------------------------------------------------------------------
// Countries in use

/** The countries the Organization employs in (the countries of its Legal Entities). */
export type CountriesInUse = (ctx: OperationContext) => Promise<readonly string[]>;

const sources = new Map<string, CountriesInUse>();

/**
 * Registers a source of the countries in use, from a composition file: the structure module
 * registers the countries of the Organization's Legal Entities. Sources add up. Returns the
 * unregistration, for tests.
 */
export function registerCountriesInUse(name: string, source: CountriesInUse): () => void {
  if (sources.has(name) && sources.get(name) !== source) throw new Error(`Countries-in-use source ${name} is registered twice`);
  sources.set(name, source);
  return () => {
    if (sources.get(name) === source) sources.delete(name);
  };
}

const fromRegisteredSources: CountriesInUse = async (ctx) => {
  const found = await Promise.all([...sources.values()].map(source => source(ctx)));
  return found.flat();
};

const countriesInUseContribution = defineContribution<CountriesInUse>('country.countriesInUse', () => fromRegisteredSources);

/** Supplies the countries in use to one context instead of the registered sources (tests, the demo). */
export function provideCountriesInUse(source: CountriesInUse): Provision {
  return countriesInUseContribution.provide(source);
}

async function countriesInUse(ctx: OperationContext): Promise<readonly string[]> {
  const found = await countriesInUseContribution.of(ctx)(ctx);
  return [...new Set(found.map(country => countryOf({ country })))].sort();
}

// ---------------------------------------------------------------------------------------------
// Views

/** One port in one pack on the page's date. */
export interface CapabilityView extends Capability {
  readonly port: string;
  readonly labelKey: string;
  readonly statutory: boolean;
}

export interface DatasetVersionView {
  readonly version: string;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly publishedAt: LocalDate;
  readonly coverageUntil: LocalDate;
  /** Copy key of what the version leaves out, or `null` when it is the whole official table. */
  readonly incomplete: string | null;
  readonly hash: string;
}

export interface DatasetView {
  readonly key: string;
  readonly labelKey: string;
  readonly coverageUntil: LocalDate;
  /** On the page's date: in force (`current`), past coverage (`stale`) or no version in force. */
  readonly status: 'current' | 'stale' | 'not_in_force';
  readonly currentVersion: string | null;
  readonly versions: readonly DatasetVersionView[];
}

export interface PackView {
  readonly code: string;
  readonly labelKey: string;
  readonly release: string;
  /** The countries the pack is written for; empty for `generic`. */
  readonly countries: readonly string[];
  /** Whether it serves every country without a pack (`generic`). */
  readonly servesOtherCountries: boolean;
  /** The Organization's countries this pack serves. */
  readonly countriesInUse: readonly string[];
  readonly capabilities: readonly CapabilityView[];
  readonly datasets: readonly DatasetView[];
}

export interface CountryPacksView {
  readonly on: LocalDate;
  readonly packs: readonly PackView[];
}

export interface CountryCapabilitiesView {
  readonly on: LocalDate;
  readonly country: string;
  readonly pack: { readonly code: string; readonly labelKey: string; readonly release: string };
  readonly capabilities: readonly CapabilityView[];
}

/**
 * The page's date when none is asked: today in UTC. The Organization's time zone belongs to its
 * Legal Entities; a day's difference does not change what a pack supports.
 */
const UTC = TimeZone.parse('UTC');
const dateOf = (ctx: OperationContext, on: LocalDate | undefined) => on ?? today(ctx.clock, UTC);

function capabilitiesOf(pack: CountryPack, on: LocalDate): CapabilityView[] {
  return registeredPorts().map(port => ({ port: port.name, labelKey: port.labelKey, statutory: port.statutory, ...packCapability(pack, port, on) }));
}

const DATASET_STATUS = { found: 'current', stale_dataset: 'stale', unsupported: 'not_in_force' } as const;

function datasetViews(pack: CountryPack, on: LocalDate): DatasetView[] {
  return datasetsOf(pack).map(({ dataset, labelKey }) => {
    const selection = selectVersion(dataset, on);
    return {
      key: dataset.key,
      labelKey,
      coverageUntil: dataset.coverageUntil,
      status: DATASET_STATUS[selection.status],
      currentVersion: selection.status === 'found' ? selection.version.version : null,
      versions: dataset.versions.map(({ version, validFrom, validTo, publishedAt, coverageUntil, incomplete, hash }) => ({ version, validFrom, validTo, publishedAt, coverageUntil, incomplete, hash })),
    };
  });
}

/** Every pack with the countries it serves, its capability map and its datasets, on a date. */
export const countryPacks = defineQuery('country.packs', async (ctx, input: { on?: LocalDate }): Promise<CountryPacksView> => {
  const on = dateOf(ctx, input.on);
  const inUse = await countriesInUse(ctx);
  const packs = registeredPacks().map((pack): PackView => ({
    code: pack.code,
    labelKey: pack.labelKey,
    release: pack.release,
    countries: pack.countries,
    servesOtherCountries: pack.code === GENERIC_PACK,
    countriesInUse: inUse.filter(country => packFor({ country }) === pack),
    capabilities: capabilitiesOf(pack, on),
    datasets: datasetViews(pack, on),
  }));
  return { on, packs };
});

/** The pack serving one country and the capability of every port there, on a date. */
export const countryCapabilities = defineQuery('country.capabilities', async (ctx, input: { country: string; on?: LocalDate }): Promise<CountryCapabilitiesView> => {
  const on = dateOf(ctx, input.on);
  const country = countryOf(input);
  const pack = packFor({ country });
  return {
    on,
    country,
    pack: { code: pack.code, labelKey: pack.labelKey, release: pack.release },
    capabilities: capabilitiesOf(pack, on),
  };
});
