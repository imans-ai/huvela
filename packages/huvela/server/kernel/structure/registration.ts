/**
 * What the structure module registers at boot, called from its composition file: the subject kinds
 * of its three records, the demo runner's "has a Legal Entity" probe, the countries of the stored
 * Legal Entities as the countries in use, and Home's first-run card.
 */
import { registerCountriesInUse } from '../country';
import { subjectKinds } from '../ids';
import { defineHomeCard, registerHomeCard } from '../nav';
import { registerExistingDataProbe } from '../seeding';
import { establishmentKind, legalEntityKind, workLocationKind } from './kinds';
import { hasLegalEntity, legalEntityCountries } from './legal-entities';

/** Home's first-run card: shown to whoever may set the structure up, until a Legal Entity exists. */
const firstRunCard = defineHomeCard({
  id: 'structure.first-run',
  order: 5,
  permission: 'huvela.structure.manage',
  visible: async ctx => !(await hasLegalEntity(ctx)),
});

export function registerStructure(): void {
  subjectKinds.register(legalEntityKind, 'structure');
  subjectKinds.register(establishmentKind, 'structure');
  subjectKinds.register(workLocationKind, 'structure');
  registerExistingDataProbe('structure.legal_entity', hasLegalEntity);
  registerCountriesInUse('structure', legalEntityCountries);
  registerHomeCard(firstRunCard);
}
