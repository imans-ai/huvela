/**
 * The `generic` Country Pack's implementation of the `people.identity` port, for every country
 * without a pack of its own and every pack that has not implemented the port yet ("records only"):
 *
 * - free-text identifier schemes, of which the Organization may make one primary and unique;
 * - no `pack_data`, no Statutory Declaration fields;
 * - dependant relations spouse or partner, child, parent and other; no exclusive purpose;
 * - a relationship's confirmation requires the legal name;
 * - the legal rendering is the legal name, with the social name beside it.
 *
 * Also the pack's table for the `people.marital_status` Catalog Kind (`people.marital-status`),
 * from the categories of the UN census recommendations, with a registered partnership.
 */
import type { OfficialCatalogContent } from '../../../kernel/catalog/ports';
import { defineStatutoryDataset, implementPort } from '../../../kernel/country/ports';
import { type PeopleIdentityPort, peopleIdentityPort } from '../../../areas/people/ports';
import { generic } from '../pack';
import { FREE_TEXT_SCHEMES, normaliseFreeText } from './domain/identity';

const identity: PeopleIdentityPort = {
  schemes: FREE_TEXT_SCHEMES.map(code => ({ code, labelKey: `huvela.pack.generic.people.schemes.${code}`, unique: false, primary: false })),
  organizationChoosesPrimary: true,
  packData: [],
  dependantRelations: ['spouse_or_partner', 'child', 'parent', 'other'].map(code => ({ code, labelKey: `huvela.pack.generic.people.relations.${code}` })),
  exclusivePurposes: [],
  declarationFields: [],
  requiredFields: [{ trigger: 'relationship_confirmation', group: 'civil_identity', fields: ['legalName'] }],
  validateIdentifier(scheme, value) {
    if (!(FREE_TEXT_SCHEMES as readonly string[]).includes(scheme)) return { valid: false, reason: 'unknown_scheme', used: [] };
    const normalised = normaliseFreeText(value);
    if (normalised === null) return { valid: false, reason: 'format', used: [] };
    return { valid: true, value: normalised, formatted: normalised, checkDigits: false, used: [] };
  },
  renderName(person) {
    return { name: person.legalName, socialName: person.socialName, used: [] };
  },
};

/** Free text only: nothing is checked against the country's rules. */
export const genericPeopleIdentity = implementPort(generic, peopleIdentityPort, identity, {
  level: 'partial',
  notes: ['huvela.pack.generic.people.notes.records_only'],
});

const status = (code: string) => ({ code, labelKey: `huvela.pack.generic.people.marital_status.${code}` });

const MARITAL_STATUSES: OfficialCatalogContent = {
  mappingRequired: false,
  items: ['single', 'married', 'civil_partnership', 'separated', 'divorced', 'widowed'].map(status),
};

export const genericMaritalStatuses = defineStatutoryDataset<OfficialCatalogContent>(generic, {
  key: 'people.marital-status',
  labelKey: 'huvela.pack.generic.people.datasets.marital_status',
  versions: [
    {
      version: '2017.1',
      validFrom: '2017-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [{ title: 'United Nations Statistics Division, Principles and Recommendations for Population and Housing Censuses, Revision 3 (marital status)', url: 'https://unstats.un.org/unsd/demographic-social/Standards-and-Methods/files/Principles_and_Recommendations/Population-and-Housing-Censuses/Series_M67rev3-E.pdf' }],
      hash: 'sha256:12effccfdd656413dd4843c7fdb161c01fed87bae018c7904cb22d3adf57016c',
      content: MARITAL_STATUSES,
    },
  ],
});

export const genericPeopleDatasets = [genericMaritalStatuses];
