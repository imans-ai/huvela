/**
 * The structure lists as the list grammar reads them: Legal Entities, Establishments and Work
 * Locations, each searched, filtered and paged over the module's own list. The search matches
 * names, and a tax identifier or registration number with or without its mask
 * (`./domain/search.ts`).
 *
 * - `searchLegalEntities`: name, trade name, tax identifier; country.
 * - `searchEstablishments`: Legal Entity, registration number, its name or address city; Legal Entity.
 * - `searchWorkLocations`: name, Establishment, address city; kind, Establishment.
 *
 * Each lists the records in use only, unless `includeInactive`.
 */
import { type ListPage, defineQuery, foldForSearch, pageOf, searchWords } from '../http';
import type { Id } from '../ids';
import { matchesIdentifier } from './domain/search';
import { type EstablishmentView, listEstablishments } from './establishments';
import { type LegalEntityView, listLegalEntities } from './legal-entities';
import type { WorkLocationKind } from './schema';
import { type WorkLocationView, listWorkLocations } from './work-locations';

interface StructureListInput {
  readonly q?: string | null;
  /** Deactivated records too; in use only by default. */
  readonly includeInactive?: boolean | null;
  readonly page?: number | null;
  readonly pageSize?: number | null;
}

const any = <T>(chosen: readonly T[] | null | undefined, value: T) => !chosen || chosen.length === 0 || chosen.includes(value);
const inState = (input: StructureListInput, record: { readonly active: boolean }) => input.includeInactive === true || record.active;

/** Every word appears in one of the texts, or finds one of the identifiers with or without its mask. */
function matches(q: string | null | undefined, texts: readonly (string | null | undefined)[], identifiers: readonly (string | null | undefined)[]): boolean {
  const words = searchWords(q);
  if (words.length === 0) return true;
  const haystack = texts.filter((text): text is string => typeof text === 'string' && text !== '').map(foldForSearch).join(' ');
  return words.every(word => haystack.includes(word) || identifiers.some(identifier => matchesIdentifier(word, identifier)));
}

export interface LegalEntityListInput extends StructureListInput {
  readonly country?: readonly string[] | null;
}

/** One page of the Legal Entities, by legal name, with the countries their filter offers. */
export const searchLegalEntities = defineQuery('structure.searchLegalEntities', async (ctx, input: LegalEntityListInput): Promise<ListPage<LegalEntityView> & { countries: string[] }> => {
  const rows = await listLegalEntities(ctx, { includeInactive: true });
  const found = rows.filter(row => inState(input, row)
    && any(input.country, row.country)
    && matches(input.q, [row.legalName, row.tradeName, row.taxIdFormatted], [row.taxId, row.taxIdFormatted]));
  return { ...pageOf(found, input), countries: [...new Set(rows.map(row => row.country))].sort() };
});

export interface EstablishmentListInput extends StructureListInput {
  readonly legalEntityId?: readonly Id[] | null;
}

/** One page of the Establishments, by Legal Entity and registration number. */
export const searchEstablishments = defineQuery('structure.searchEstablishments', async (ctx, input: EstablishmentListInput): Promise<ListPage<EstablishmentView>> => {
  const rows = await listEstablishments(ctx, { includeInactive: true });
  return pageOf(rows.filter(row => inState(input, row)
    && any(input.legalEntityId, row.legalEntityId)
    && matches(input.q, [row.legalEntityName, row.attributes?.name, row.attributes?.address?.city], [row.registrationNumber, row.registrationFormatted])), input);
});

export interface WorkLocationListInput extends StructureListInput {
  readonly kind?: readonly WorkLocationKind[] | null;
  readonly establishmentId?: readonly Id[] | null;
}

/** One page of the Work Locations, by Legal Entity and name. */
export const searchWorkLocations = defineQuery('structure.searchWorkLocations', async (ctx, input: WorkLocationListInput): Promise<ListPage<WorkLocationView>> => {
  const rows = await listWorkLocations(ctx, { includeInactive: true });
  return pageOf(rows.filter(row => inState(input, row)
    && any(input.kind, row.kind)
    && (!input.establishmentId || input.establishmentId.length === 0 || (row.establishmentId !== null && input.establishmentId.includes(row.establishmentId)))
    && matches(input.q, [row.name, row.establishmentName, row.address?.city], [])), input);
});
