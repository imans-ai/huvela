/**
 * Composition registration of operation group `relationships/core` of the `people` area: the
 * `generic` pack's `people.relationship` implementation, handed to the group as the fallback for
 * packs without one, the `br` pack's with Tabelas 01 and 19 and the admission types, then the
 * group's own registrations (subject kinds, fact groups, Person reach, the Employment tab's rule,
 * list filters, worklists and columns, settings keys, the Movement reason Catalog Kind, the
 * Extensible Entity and the due-work handlers). Run at boot by `server/composition/people.ts`, in
 * the group order.
 */
import { registerDataset, registerPortImplementation } from '../../../kernel/country';
import { registerRelationshipsCore, useGenericRelationship } from '../../../areas/people';
import { brPeopleRelationship, brRelationshipDatasets } from '../../../packs/br/people';
import { genericPeopleRelationship } from '../../../packs/generic/people';

export function register(): void {
  registerPortImplementation(genericPeopleRelationship);
  useGenericRelationship(genericPeopleRelationship.implementation);
  registerPortImplementation(brPeopleRelationship);
  registerDataset(...brRelationshipDatasets);
  registerRelationshipsCore();
}
