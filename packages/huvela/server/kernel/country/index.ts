/**
 * Server entry point of the `country` kernel module: the country layer (ADR 0005).
 *
 * Core code asks a Country Pack through a port and never tests the country. Every lookup takes
 * anything that carries a `country` (a Legal Entity value, without importing the structure
 * module); a country without a pack of its own is served by `generic`.
 *
 * - `packFor(entity)`: the pack serving the country.
 * - `capability(entity, port, on)`: `supported`, `partial` or `unsupported` on a date, with notes.
 *   Derived from what packs registered; a port nobody implements is `unsupported`.
 * - `portFor(entity, port, on)`: the implementation, or a thrown `unsupported` naming port and pack.
 * - `dataset(entity, key, on)`: a Statutory Dataset on the date of the fact, with its pin (pack,
 *   release, key, version, hash), or `stale_dataset` with the coverage date, or `unsupported`.
 * - `validateIdentifier(entity, kind, value)` and `identifierKinds(entity, use?)`: the first port.
 * - Registration, from composition files: `registerCountryPack`, `registerPort`,
 *   `registerPortImplementation`, `registerDataset`; `registerCountriesInUse` (the structure module
 *   says where the Organization employs).
 * - Queries for screens: `countryPacks` (the Country packs page), `countryCapabilities` (flags).
 *
 * A module declares its port with `definePort` in its own `ports.ts`; its pack implementations live
 * in `server/packs/<pack>/<module>/` and are built with `./ports.ts`, which is all a pack imports.
 *
 * Hidden: the dataset file format with its dates, sources and hash; version selection by fact
 * date; hash verification; coverage checks; the pack release written into pins. There is no
 * customer-editable dataset, no stored formula and no network call to check for updates.
 */
export {
  capability, dataset, identifierKinds, packFor, portFor, registerCountryPack, registerDataset, registerPort, registerPortImplementation,
  validateIdentifier,
} from './registry';
export type { CountryHolder } from './registry';
export { countryCapabilities, countryPacks, provideCountriesInUse, registerCountriesInUse } from './overview';
export type {
  CapabilityView, CountriesInUse, CountryCapabilitiesView, CountryPacksView, DatasetVersionView, DatasetView, PackView,
} from './overview';
export { CAPABILITY_LEVELS, GENERIC_PACK, IDENTIFIER_USES, definePort, identifierPort } from './ports';
export type {
  Capability, CapabilityLevel, CountryPack, DatasetFound, DatasetPin, DatasetResult, DatasetStale, DatasetUnsupported, IdentifierAccepted,
  IdentifierCheck, IdentifierKind, IdentifierPort, IdentifierRefused, IdentifierUse, Port, PortImplementation, StatutoryDataset,
} from './ports';
export type { JsonValue } from './ports';
