/**
 * What the catalog module registers at boot, called from its composition file: the subject kind of
 * an Organization Item and the example Catalog Kind (until the people area declares it itself).
 */
import { subjectKinds } from '../ids';
import { catalogItemKind } from './items';
import { educationLevel } from './ports';
import { registerCatalogKind } from './registry';

export function registerCatalog(): void {
  subjectKinds.register(catalogItemKind, 'catalog');
  registerCatalogKind(educationLevel);
}
