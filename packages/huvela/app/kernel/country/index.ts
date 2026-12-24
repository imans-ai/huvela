/**
 * Client entry point of the `country` kernel module: the Country packs page and the capability
 * flags every screen may read. Never imports `server/` (ADR 0010); the response types mirror the
 * routes under `/api/huvela/ui/country/`.
 *
 * - `useCountryPacks()`: every pack, for the Country packs page, rendered with `CountryPackCard`.
 * - `useCountryCapabilities(country)`: the pack serving one country and `level(port)` /
 *   `notes(port)` for banners; `HuvelaRecordsOnlyNotice` shows the "records only" notice.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../screens';
import { type CapabilityFlags, type CountryCapabilitiesResponse, type CountryPacksResponse, capabilityFlags } from './capabilities';

export { capabilityFlags, levelColor, periodCopy } from './capabilities';
export type {
  CapabilityFlags, CapabilityLevel, CapabilityRow, CountryCapabilitiesResponse, CountryPacksResponse, DatasetRow, DatasetVersionRow, PackRow,
} from './capabilities';
export { default as HuvelaRecordsOnlyNotice } from './HuvelaRecordsOnlyNotice.vue';
export { default as CountryPackCard } from './CountryPackCard.vue';

/** Every installed pack with what it serves, supports and ships, on today's date. */
export function useCountryPacks(): HuvelaQuery<CountryPacksResponse> {
  return useHuvelaQuery<CountryPacksResponse>('/api/huvela/ui/country/packs', {
    isEmpty: response => response.packs.length === 0,
  });
}

/** The capability flags of one country (an ISO 3166-1 alpha-2 code, such as a Legal Entity's). */
export function useCountryCapabilities(country: MaybeRefOrGetter<string>): HuvelaQuery<CapabilityFlags> {
  return useHuvelaQuery<CountryCapabilitiesResponse, CapabilityFlags>('/api/huvela/ui/country/capabilities', {
    query: () => ({ country: toValue(country) }),
    select: capabilityFlags,
  });
}
