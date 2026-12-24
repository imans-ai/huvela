import { GENERIC_PACK, defineCountryPack } from '../../kernel/country/ports';

/**
 * The `generic` Country Pack: it serves every country without a pack of its own. Records, Company
 * Policies, approvals and documents work there; anything statutory answers `unsupported`, and the
 * screens say "records only" (ADR 0005).
 */
export const generic = defineCountryPack({
  code: GENERIC_PACK,
  countries: [],
  release: '2026.12.1',
  labelKey: 'huvela.country.packs.generic',
});
