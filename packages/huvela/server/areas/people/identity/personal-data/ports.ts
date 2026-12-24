/**
 * Ports declared by operation group `identity/personal-data` of the `people` area. Re-exported by
 * the area's `ports.ts`, the file Country Packs import.
 *
 * The `people.personalData` Country Pack port: for each field group, the policies an Organization
 * may choose (`direct`, `request`, `hr_only`) and whether a change needs a supporting Document (a
 * name change, for instance), and which groups are statutory, so that an applied change to them is
 * announced once per affected Legal Entity for the filing area. A pack that has not implemented it
 * sets no bounds and marks nothing statutory, and the defaults apply.
 *
 * The pack fields of each group (`pack_data`) are declared in the `people.identity` port of
 * `identity/persons` (`packData`, `requiredFields`).
 */
import { definePort } from '../../../../kernel/country';
import type { FieldGroup, PolicyBound } from './domain/policy';

export type { FieldGroup as PersonalDataGroup, Policy as ChangePolicy, PolicyBound as ChangePolicyBound } from './domain/policy';

export interface PeoplePersonalDataPort {
  readonly bounds: readonly PolicyBound[];
  /** Field groups whose applied changes the pack reports to an authority. */
  readonly statutoryGroups: readonly FieldGroup[];
}

export const peoplePersonalDataPort = definePort<PeoplePersonalDataPort>({
  name: 'people.personalData',
  statutory: false,
  labelKey: 'huvela.people.identity_personal_data.ports.personal_data',
});
