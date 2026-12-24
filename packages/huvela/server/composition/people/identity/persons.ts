/**
 * Composition registration of operation group `identity/persons` of the `people` area: the
 * `generic` pack's `people.identity` implementation and marital-status table, the `br` pack's
 * implementation with Tabela 07 and the Statutory Declaration codes, the generic implementation
 * handed to the group as the fallback for packs without one, then the group's own registrations
 * (subject kinds, Person reach, record tabs, settings keys, Catalog Kind, Extensible Entity). Run
 * at boot by `server/composition/people.ts`, in the group order.
 */
import { registerDataset, registerPortImplementation } from '../../../kernel/country';
import { registerPersons, useGenericIdentity } from '../../../areas/people';
import { brIdentityDatasets, brPeopleIdentity } from '../../../packs/br/people';
import { genericMaritalStatuses, genericPeopleIdentity } from '../../../packs/generic/people';

export function register(): void {
  registerPortImplementation(genericPeopleIdentity);
  registerDataset(genericMaritalStatuses);
  registerPortImplementation(brPeopleIdentity);
  registerDataset(...brIdentityDatasets);
  useGenericIdentity(genericPeopleIdentity.implementation);
  registerPersons();
}
